import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { AFFIDAVIT_ENTITIES, CONTESTED, candidacySelect, latestAffidavit } from "@/lib/data/affidavit";
import { lookupPin } from "@/lib/data/pin";
import { loadSuppressions, withNested, withSuppression } from "@/lib/data/suppression";

// Story 8.5: this service is the reader behind /representatives/discover and /representatives/:id, so it hides
// suppressed Persons and parties itself (one loadSuppressions per call).
type WithParty = { id: string; party: { id: string } | null };
async function visible<T extends WithParty>(rows: T[]): Promise<T[]> {
  const s = await loadSuppressions(["Person", "PoliticalParty"]);
  return withNested(s, "PoliticalParty", withSuppression(s, "Person", rows), "party");
}

export class DiscoveryService {
  /**
   * Search representatives by State Code (e.g., 'DL' or 'UP')
   */
  static async findRepresentativesByState(stateCode: string) {
    return visible(await prisma.person.findMany({
      where: {
        stateCode: stateCode,
        chamber: { in: ["lok_sabha", "rajya_sabha", "state_assembly"] },
      },
      include: {
        party: true,
      },
      orderBy: { name: "asc" },
    }));
  }

  /**
   * Search representatives by Constituency Name
   */
  static async findRepresentativesByConstituency(constituencyName: string) {
    return visible(await prisma.person.findMany({
      where: {
        constituency: { contains: constituencyName, mode: "insensitive" },
        chamber: { in: ["lok_sabha", "state_assembly"] },
      },
      include: { party: true },
    }));
  }

  /**
   * Resolve PIN Code to constituencies and fetch reps
   */
  static async findRepresentativesByPinCode(pincode: string) {
    const { results } = await lookupPin(pincode);
    if (results.length) {
      // With the State: two States can have a constituency of one name.
      return visible(await prisma.person.findMany({
        where: { chamber: "lok_sabha", OR: results.map((r) => ({ constituency: r.name, stateCode: r.parent?.code.slice(3) })) },
        include: { party: true },
      }));
    }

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
