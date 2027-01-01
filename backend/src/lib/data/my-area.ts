import { prisma } from "@/lib/db";
import { hiddenPartyNames } from "@/lib/data/house-parties";
import { getJurisdictionView } from "@/lib/data/jurisdiction";
import { foldName } from "@/lib/data/name-search";
import { currentHolders, currentOfficeSelect } from "@/lib/data/office";
import { photosOf } from "@/lib/data/photo";
import { lookupPin } from "@/lib/data/pin";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { headKey, LOCAL_BODIES } from "@shared/data/local-bodies";
import { coveragePublic } from "@shared/flags";
import type { AreaCard, AreaChoice, AreaView } from "@/types/views/area";

// Who represents a place (redesign phase 4b): a Lok Sabha constituency, found by PIN code, State or name, and its offices.

export interface AreaQuery { pin?: string; pc?: string; state?: string; q?: string }
type Seat = AreaChoice & { stateCode: string };

/** Every Lok Sabha constituency of today with who sits for it, by name. */
async function lokSabhaSeats(now: Date): Promise<Seat[]> {
  const s = await loadSuppressions(["Person", "Tenure", "Position", "Jurisdiction"]);
  const place = { id: true, code: true, name: true } as const;
  const rows = await prisma.position.findMany({
    where: { seatNo: { not: null }, institution: { slug: "lok-sabha" }, jurisdiction: { kind: "PC", AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validTo: null }, { validTo: { gt: now } }] }] } },
    select: {
      id: true, jurisdiction: { select: { ...place, parent: { select: place } } },
      tenures: { where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] }, orderBy: [{ startDate: "desc" }, { id: "asc" }], select: { id: true, person: { select: { id: true, name: true } } } },
    },
  });
  return withSuppression(s, "Position", rows).flatMap((p) => {
    const pc = p.jurisdiction && withSuppression(s, "Jurisdiction", p.jurisdiction), parent = pc?.parent && withSuppression(s, "Jurisdiction", pc.parent);
    if (!pc?.name || !parent?.name) return [];
    const mp = withSuppression(s, "Tenure", p.tenures).map((t) => withSuppression(s, "Person", t.person)).find(Boolean);
    return [{ code: pc.code, name: pc.name, state: parent.name, stateCode: parent.code, mp: mp?.name ?? null, vacant: !p.tenures.length }];
  }).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

function pick(seats: Seat[], { pc, state, q }: AreaQuery): Seat[] {
  if (pc) return seats.filter((x) => x.code === pc);
  if (state) return seats.filter((x) => x.stateCode === state);
  const words = foldName(q ?? "").split(" ").filter(Boolean);
  return words.length ? seats.filter((x) => [x.name, x.mp ?? ""].some((n) => words.every((w) => foldName(n).includes(w)))) : [];
}

/** The member, the Chief Minister and the Governor of one constituency, and the head of each town the PIN code reaches. A Union Territory without an assembly has no Chief Minister and no MLA. */
async function cardsOf(seat: Seat, pin: string | undefined, now: Date): Promise<AreaCard[]> {
  const keys = LOCAL_BODIES.filter((b) => pin && b.pins.includes(pin)).map((b) => headKey(b.code));
  const [own, state, s, heads] = await Promise.all([
    getJurisdictionView(seat.code, now), getJurisdictionView(seat.stateCode, now), loadSuppressions(["Person", "PoliticalParty", "Position", "Tenure", "Jurisdiction", "Institution"]),
    keys.length ? prisma.position.findMany({ where: { catalogueKey: { in: keys } }, orderBy: { title: "asc" }, select: { ...currentOfficeSelect(now), jurisdictionId: true } }) : [],
  ]);
  const towns = withSuppression(s, "Position", heads).filter((p) => !s.has("Institution", p.institution.id) && !(p.jurisdictionId && s.has("Jurisdiction", p.jurisdictionId)))
    .map((p) => ({ title: p.title, vacant: p.vacancies.length > 0, ...currentHolders(s, p, now, now) }));
  const hidden = await hiddenPartyNames(s);
  const mp = own?.lokSabha[0];
  const office = (role: "governor" | "chief-minister") => state?.leadership.find((o) => o.role === role);
  const cm = office("chief-minister"), governor = office("governor");
  const holders = { mp: mp?.state === "held" ? mp.holder : null, cm: cm?.holders[0], governor: governor?.holders[0] };
  const ids = [...Object.values(holders), ...towns.map((x) => x.holders[0])].flatMap((h) => (h ? [h.person.id] : []));
  const photos = await photosOf(withSuppression(s, "Person", ids.length ? await prisma.person.findMany({ where: { id: { in: ids } }, select: { id: true, photoUrl: true } }) : []));

  const empty = { name: null, slug: null, party: null, photo: null, since: null, sourceUrl: null };
  const card = (role: AreaCard["role"], title: string, h: typeof holders[keyof typeof holders], since: string | null, vacant: boolean): AreaCard => h ? {
    role, title, status: "held", name: h.person.name, slug: h.person.slug, photo: photos.get(h.person.id) ?? null, since,
    party: h.party && !hidden.has(foldName(h.party)) ? h.party : null, sourceUrl: h.provenance?.source.url ?? null,
  } : { ...empty, role, title, status: vacant ? "vacant" : "unknown" };
  const since = (h: typeof holders.cm) => (h && !h.startDateApproximate ? h.startDate : null);
  return [
    card("mp", "Member of the Lok Sabha", holders.mp, holders.mp && !holders.mp.sinceApproximate ? holders.mp.since : null, mp?.state === "vacant"),
    ...(cm ? [
      { ...empty, role: "mla" as const, title: "Member of the Legislative Assembly", status: coveragePublic() ? "choose" as const : "unpublished" as const },
      card("cm", cm.title, holders.cm, since(holders.cm), !!cm.vacancy),
    ] : []),
    ...(governor ? [card("governor", governor.title, holders.governor, since(holders.governor), !!governor.vacancy)] : []),
    ...towns.map((x) => card("local", x.title, x.holders[0], since(x.holders[0]), x.vacant && !x.held)),
  ];
}

/** One constituency gives its cards, several give choices, none gives neither. */
export async function getMyArea(query: AreaQuery, now = new Date()): Promise<AreaView> {
  const seats = await lokSabhaSeats(now);
  const pin = query.pin ? await lookupPin(query.pin, now) : null;
  const inPin = pin?.results.flatMap((r) => seats.find((x) => x.code === r.code) ?? []);
  // With a PIN code too, the constituency is the one picked from its choices.
  const found = inPin ? inPin.filter((x) => !query.pc || x.code === query.pc) : pick(seats, query);
  const partial = !query.pc && !!inPin && inPin.length < pin!.total;
  const one = found.length === 1 && !partial ? found[0] : null;
  return {
    states: Array.from(new Map(seats.map((x) => [x.stateCode, x.state])), ([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name, "en")),
    choices: one ? [] : found.map(({ code, name, state, mp, vacant }) => ({ code, name, state, mp, vacant })),
    partial,
    place: one && { code: one.code, name: one.name, state: one.state, stateCode: one.stateCode },
    cards: one ? await cardsOf(one, query.pin, now) : [],
  };
}
