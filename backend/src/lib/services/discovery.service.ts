import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { AFFIDAVIT_ENTITIES, CONTESTED, candidacySelect, latestAffidavit } from "@/lib/data/affidavit";
import { photosOf } from "@/lib/data/photo";
import { lookupPin } from "@/lib/data/pin";
import { getActiveTenuresForPositions } from "@/lib/data/tenure";
import { loadSuppressions, withNested, withSuppression } from "@/lib/data/suppression";

// Story 8.5: this service is the reader behind /representatives/discover and /representatives/:id, so it hides
// suppressed Persons and parties itself (one loadSuppressions per call).
type WithParty = { id: string; party: { id: string } | null };
async function visible<T extends WithParty>(rows: T[]): Promise<T[]> {
  const s = await loadSuppressions(["Person", "PoliticalParty"]);
  return withNested(s, "PoliticalParty", withSuppression(s, "Person", rows), "party");
}

const CHAMBERS: Record<string, string> = { "lok-sabha": "lok_sabha", "rajya-sabha": "rajya_sabha", "state-legislative-assembly": "state_assembly" };
const TITLES: Record<string, string> = { lok_sabha: "Member of Parliament, Lok Sabha", rajya_sabha: "Member of Parliament, Rajya Sabha", state_assembly: "Member of the Legislative Assembly" };
const ORDER = Object.values(CHAMBERS);

/**
 * Today's holders of the seats in the matching Jurisdictions. Read from Tenures, not from Person.chamber/state, which only
 * the first seeded people have. Suppressed people, seats and parties are left out here (Story 8.5).
 */
async function seatHolders(jurisdiction: Prisma.JurisdictionWhereInput, take?: number) {
  const now = new Date();
  const s = await loadSuppressions(["Person", "PoliticalParty", "Position", "Institution", "Jurisdiction"]);
  const rows = await prisma.position.findMany({
    where: {
      seatNo: { not: null }, institution: { slug: { in: Object.keys(CHAMBERS) } },
      // A constituency closed by delimitation has no seat any more.
      jurisdiction: { AND: [jurisdiction, { OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validTo: null }, { validTo: { gt: now } }] }] },
    },
    orderBy: [{ jurisdiction: { name: "asc" } }, { id: "asc" }],
    take,
    select: {
      id: true, institution: { select: { id: true, slug: true } },
      jurisdiction: { select: { id: true, name: true, kind: true, parent: { select: { id: true, name: true } } } },
    },
  });
  const seats = withSuppression(s, "Position", rows).filter((p) => !s.has("Institution", p.institution.id));
  const [active, parties] = await Promise.all([
    getActiveTenuresForPositions(seats.map((p) => p.id), now),
    prisma.politicalParty.findMany({ select: { id: true, name: true, abbreviation: true, color: true } }),
  ]);
  const holders = Array.from(active.values()).flatMap((t) => (t && typeof t === "object" ? [t.person] : []));
  const photos = await photosOf(withSuppression(s, "Person", holders));
  const partyByName = new Map(parties.map((p) => [p.name, p]));
  return seats.flatMap((p) => {
    const t = active.get(p.id);
    const j = p.jurisdiction && withSuppression(s, "Jurisdiction", p.jurisdiction);
    if (!j || !t || typeof t !== "object") return [];
    const parent = j.parent && withSuppression(s, "Jurisdiction", j.parent);
    const chamber = CHAMBERS[p.institution.slug] ?? null;
    const known = t.partyName ? partyByName.get(t.partyName) : t.person.party;
    const hidden = s.has("Person", t.person.id, "partyId") || (known && s.has("PoliticalParty", known.id));
    return [{
      id: t.person.id, name: t.person.name, photo: photos.get(t.person.id) ?? null, profile: t.person.profile,
      designation: t.person.designation ?? (chamber && TITLES[chamber]),
      // The party of this term. One we have no record of keeps the name its Source writes.
      party: hidden ? null : { abbreviation: known?.abbreviation ?? t.partyName, color: known?.color ?? null },
      constituency: j.kind === "STATE" ? null : j.name,
      state: j.kind === "STATE" ? j.name : parent?.name ?? null,
      level: chamber === "state_assembly" ? "state" : "central", chamber,
    }];
  }).sort((a, b) => ORDER.indexOf(a.chamber ?? "") - ORDER.indexOf(b.chamber ?? ""));
}

export class DiscoveryService {
  /** The MPs and MLAs of a State, by its name as the page sends it ("Rajasthan") or its code ("RJ"). */
  static async findRepresentativesByState(state: string) {
    const match = { kind: "STATE" as const, OR: [{ name: state }, { code: `IN-${state}` }] };
    return seatHolders({ OR: [match, { kind: { in: ["PC", "AC"] }, parent: match }] });
  }

  /** The MPs and MLAs of the constituencies whose name holds the phrase. */
  static async findRepresentativesByConstituency(name: string) {
    // Joined names are stored with an en dash ("Jhalawar–Baran"); people type a hyphen.
    const names = Array.from(new Set([name.trim(), name.trim().replace(/-/g, "–")]));
    return seatHolders({ kind: { in: ["PC", "AC"] }, OR: names.map((n) => ({ name: { contains: n, mode: "insensitive" as const } })) }, 100);
  }

  /**
   * Resolve PIN Code to constituencies and fetch reps
   */
  static async findRepresentativesByPinCode(pincode: string) {
    const { results } = await lookupPin(pincode);
    if (results.length) return seatHolders({ code: { in: results.map((r) => r.code) } });

    const pinData = await prisma.pinCode.findUnique({ where: { code: pincode }, include: { district: { include: { state: true } } } });

    // Fallback: If we only know the state from the district
    if (pinData?.district?.state?.code) {
      return this.findRepresentativesByState(pinData.district.state.code);
    }

    return [];
  }

  /**
   * Geospatial search: Resolve GPS coordinates to constituencies using PostGIS
   */
  static async findRepresentativesByLocation(lat: number, lng: number) {
    try {
      // Execute PostGIS ST_Contains query
      const constituencies = await prisma.$queryRaw<{ name: string }[]>`
        SELECT name
        FROM "Constituency"
        WHERE ST_Contains(geom, ST_SetSRID(ST_Point(${lng}, ${lat}), 4326))
      `;

      if (constituencies && constituencies.length > 0) {
        // Collect reps from the found overlapping constituencies (usually 1 Lok Sabha + 1 Vidhan Sabha)
        const names = constituencies.map((c) => c.name);
        return visible(await prisma.person.findMany({
          where: {
            constituency: { in: names },
          },
          include: { party: true },
        }));
      }
      return [];
    } catch (error) {
      console.error("Geospatial query failed (PostGIS may not be initialized):", error);
      // Fallback for development/testing if PostGIS isn't fully seeded
      return [];
    }
  }

  /**
   * Fetch a highly detailed profile of a single representative. Declared assets and cases only `withAffidavits`: the route
   * asks canSeeAffidavits() (Story 10.10).
   */
  static async getRepresentativeProfile(id: string, withAffidavits = false) {
    const found = await prisma.person.findUnique({
      where: { id },
      include: {
        party: true,
        partyHistory: { include: { party: true }, orderBy: { validFrom: "desc" } },
        roles: { include: { institution: true, committee: true }, orderBy: { validFrom: "desc" } },
        electionResults: { include: { constituency: true }, orderBy: { year: "desc" } },
        candidacies: { where: CONTESTED, orderBy: { election: { year: "desc" } }, select: candidacySelect },
      },
    });

    if (!found) return null;
    const s = await loadSuppressions(["Person", "PoliticalParty", "Institution", ...AFFIDAVIT_ENTITIES]);
    const shown = withSuppression(s, "Person", found);
    if (!shown) return null;
    const { candidacies, ...p } = shown;
    const person = {
      ...p,
      party: withSuppression(s, "PoliticalParty", p.party),
      // A membership of a hidden party, or a role in a hidden Institution, is itself the hidden Fact: drop the row.
      partyHistory: withNested(s, "PoliticalParty", p.partyHistory.filter((h) => !s.has("PoliticalParty", h.partyId)), "party"),
      roles: withNested(s, "Institution", p.roles.filter((r) => !(r.institutionId && s.has("Institution", r.institutionId))), "institution"),
    };

    const { assets, criminalCases } = withAffidavits ? latestAffidavit(s, candidacies) : { assets: null, criminalCases: null };
    return {
      ...person,
      // Ensure these JSON fields are parsed cleanly
      socialLinks: person.socialLinks as Record<string, string> || {},
      assets, criminalCases,
      performance: person.profile as Record<string, any> || {},
    };
  }
}
