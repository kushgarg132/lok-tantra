import { prisma } from "@/lib/db";
import { photosOf } from "@/lib/data/photo";
import { parseStatements } from "@/lib/data/power-statements";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { isActiveOn } from "@/lib/data/tenure-rules";
import { OFFICE_CARDS } from "@/data/office-cards";
import type { PowerView } from "@/types/views/power";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The Power board: its twelve offices with every term on record, so the page can show any date without another request,
 * and the dated events. The date rules run in the browser (shared/src/data/tenure-rules.ts). A hidden Institution
 * keeps its card and loses what we know about it.
 */
export async function getPowerView(now = new Date()): Promise<PowerView> {
  const s = await loadSuppressions(["Institution", "Position", "Tenure", "Person", "TimelineEvent", "PoliticalParty"]);
  const hiddenParties = s.hidden("PoliticalParty");
  const [institutions, positions, events, parties] = await Promise.all([
    prisma.institution.findMany({
      where: { slug: { in: OFFICE_CARDS.map((c) => c.id) } }, select: { id: true, slug: true, powerStatements: true },
    }),
    prisma.position.findMany({
      where: { title: { in: Array.from(new Set(OFFICE_CARDS.map((c) => c.holderTitle))) }, seatNo: null },
      select: {
        id: true, title: true, institutionId: true, powerStatements: true,
        vacancies: {
          where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gt: now } }] }, orderBy: { startsOn: "desc" }, take: 1,
          select: { startsOn: true },
        },
        tenures: {
          where: { startDate: { lte: now } }, orderBy: [{ startDate: "asc" }, { id: "asc" }],
          select: {
            id: true, startDate: true, endDate: true, startDateApproximate: true, partyName: true, sourceUrl: true,
            source: { select: { url: true } }, person: { select: { id: true, name: true, photoUrl: true } },
          },
        },
      },
    }),
    prisma.timelineEvent.findMany({
      select: { id: true, date: true, displayDate: true, title: true, description: true }, orderBy: { date: "asc" },
    }),
    hiddenParties.length ? prisma.politicalParty.findMany({ where: { id: { in: hiddenParties } }, select: { name: true, abbreviation: true } }) : [],
  ]);
  // A term keeps its party as the Source's text, so a hidden party is matched by name.
  const partyHidden = new Set(parties.flatMap((p) => [p.name, p.abbreviation]));
  const bySlug = new Map(withSuppression(s, "Institution", institutions).map((i) => [i.slug, i]));
  const byTitle = new Map(withSuppression(s, "Position", positions).filter((p) => !s.has("Institution", p.institutionId)).map((p) => [p.title, p]));

  const photos = await photosOf(withSuppression(s, "Person", positions.flatMap((p) => p.tenures.map((t) => t.person))));

  return {
    offices: OFFICE_CARDS.map((card) => {
      const inst = bySlug.get(card.id);
      const pos = inst ? byTitle.get(card.holderTitle) : undefined;
      const own = pos && pos.institutionId === inst?.id ? pos : undefined; // not the head another body lends to this card
      const terms = withSuppression(s, "Tenure", pos?.tenures ?? []).flatMap((t) => {
        const person = withSuppression(s, "Person", t.person);
        return person ? [{ ...t, person }] : [];
      });
      const powers = own ? parseStatements(own.powerStatements, own.id) : [];
      const vacancy = terms.some((t) => isActiveOn(t, now)) ? undefined : pos?.vacancies[0];
      return {
        id: card.id,
        focusIds: [card.id, ...(inst ? [inst.id] : []), ...(own ? [own.id] : [])],
        vacantSince: vacancy ? ymd(vacancy.startsOn) : null,
        powers: powers.length || !inst ? powers : parseStatements(inst.powerStatements, inst.id),
        terms: terms.map((t) => ({
          id: t.id, name: t.person.name, photo: photos.get(t.person.id) ?? null, party: s.has("Person", t.person.id, "partyId") || (t.partyName && partyHidden.has(t.partyName)) ? null : t.partyName,
          startDate: ymd(t.startDate), startDateApproximate: t.startDateApproximate, endDate: t.endDate ? ymd(t.endDate) : null,
          sourceUrl: t.endDate ? null : t.sourceUrl ?? t.source?.url ?? null,
        })),
      };
    }),
    events: withSuppression(s, "TimelineEvent", events)
      .map((e) => ({ date: ymd(e.date), displayDate: e.displayDate, title: e.title, description: e.description })),
  };
}
