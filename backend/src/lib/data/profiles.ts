import { prisma } from "@/lib/db";
import { gatedPeople, NOT_DISTRICT_OFFICE } from "@/lib/data/district-gate";
import { isActiveOn, resolveOfficeState, windowState } from "@/lib/data/tenure-rules";
import { articlesOf } from "@/lib/services/temporal-graph";
import { parseStatements } from "@/lib/data/power-statements";
import { AFFIDAVIT_ENTITIES, CONTESTED, candidacySelect, latestAffidavit } from "@/lib/data/affidavit";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import type { OfficeProfile, PersonProfile, PowerStatement } from "@/types/power-explorer";

const PERSON_SOURCE = "LokTantra records";
// An Office cites the Constitution when its basis or any of its powers names an Article; otherwise its powers name their own sources.
const officeSource = (basisText: string | null, powers: PowerStatement[]) =>
  articlesOf(basisText).length > 0 || powers.some((p) => p.articles.length > 0) ? "Constitution of India; LokTantra records" : PERSON_SOURCE;
const ACCOUNTABILITY_SOURCE = "election affidavits"; // the publisher once there is one: the Election Commission or ADR (Story 10.10)
const ELECTIONS_SOURCE = "Election Commission of India";

const ymd = (d: Date) => d.toISOString().slice(0, 10);
// Same basis fields as the graph node (temporal-graph.ts buildTemporalGraph).
const basis = (b: string | null) => ({ constitutionalBasisText: b?.trim() || null, constitutionalArticles: articlesOf(b) });

export type OfficeAbsence = "not-established" | "discontinued";

/**
 * An Office (Position id) with its holder on `date`, else an Institution (Institution id); null when neither exists,
 * the absence reason when it exists but not on `date` (same window rule as the graph).
 */
export async function getOfficeProfile(id: string, date: string): Promise<OfficeProfile | OfficeAbsence | null> {
  const at = new Date(date);
  // Seat Positions (Story 8.3) are not Offices: no powers or basis to show, so they fall through to not-found.
  const row = await prisma.position.findFirst({
    where: { id, seatNo: null, ...NOT_DISTRICT_OFFICE },
    select: {
      id: true, title: true, constitutionalBasis: true, powerStatements: true, appointedBy: true, removableBy: true,
      institution: { select: { id: true, name: true, establishedOn: true, abolishedOn: true } },
      tenures: {
        // Only tenures overlapping the date (both ends inclusive, as tenure-rules); resolveOfficeState picks one.
        where: { startDate: { lte: at }, OR: [{ endDate: null }, { endDate: { gte: at } }] },
        select: {
          id: true, startDate: true, endDate: true, startDateApproximate: true,
          person: { select: { id: true, name: true, photoUrl: true, party: { select: { id: true, abbreviation: true } } } },
        },
      },
    },
  });

  // Story 8.5: a hidden Office, or one of a hidden Institution, is not found; hidden Tenures and holders drop out
  // (the Office then reads vacant on `date`), hidden fields are null.
  const s = await loadSuppressions(["Position", "Institution", "Tenure", "Person", "PoliticalParty"]);
  if (row && (s.has("Position", row.id) || s.has("Institution", row.institution.id))) return null;
  const position = row && {
    ...withSuppression(s, "Position", row)!,
    tenures: withSuppression(s, "Tenure", row.tenures).flatMap((t) => {
      const person = withSuppression(s, "Person", t.person);
      return person ? [{ ...t, person: { ...person, party: withSuppression(s, "PoliticalParty", person.party) } }] : [];
    }),
  };

  if (position) {
    const inst = withSuppression(s, "Institution", position.institution)!;
    // Same rule as the graph node's occupant: tenure rules plus the Institution's existence window.
    const { state, tenure } = resolveOfficeState(
      position.tenures.map((t) => ({ ...t, positionId: position.id })), position.id, at,
      { establishedOn: inst.establishedOn, abolishedOn: inst.abolishedOn },
    );
    if (state === "not-established" || state === "discontinued") return state;
    const powers = parseStatements(position.powerStatements, position.id);
    return {
      id: position.id, kind: "office", title: position.title, institutionName: inst.name,
      ...basis(position.constitutionalBasis), powers,
      appointedBy: position.appointedBy, removableBy: position.removableBy,
      holder: tenure && {
        personId: tenure.person.id, name: tenure.person.name, photoUrl: tenure.person.photoUrl,
        partyAbbreviation: tenure.person.party?.abbreviation ?? null,
        tenureStartDate: ymd(tenure.startDate), startDateApproximate: tenure.startDateApproximate,
      },
      source: officeSource(position.constitutionalBasis, powers),
    };
  }

  const inst = withSuppression(s, "Institution", await prisma.institution.findUnique({
    where: { id },
    select: {
      id: true, name: true, constitutionalBasis: true, powerStatements: true, appointedBy: true, removableBy: true,
      establishedOn: true, abolishedOn: true,
    },
  }));
  // Not established yet or abolished on `date`: no profile for that date, same rule as the graph.
  if (!inst) return null;
  const absent = windowState(inst, at);
  if (absent) return absent;
  const powers = parseStatements(inst.powerStatements, inst.id);
  return {
    id: inst.id, kind: "institution", title: inst.name, institutionName: null,
    ...basis(inst.constitutionalBasis), powers,
    appointedBy: inst.appointedBy, removableBy: inst.removableBy, holder: null, source: officeSource(inst.constitutionalBasis, powers),
  };
}

/**
 * A Person with every Tenure (earliest first), accountability data and every Office held on `date`. Declared assets and cases
 * only `withAffidavits`: the route asks canSeeAffidavits() (Story 10.10).
 */
export async function getPersonProfile(id: string, date: string, withAffidavits = false): Promise<PersonProfile | null> {
  const found = await prisma.person.findUnique({
    where: { id },
    select: {
      id: true, name: true, photoUrl: true,
      party: { select: { id: true, abbreviation: true } },
      tenures: {
        where: { position: NOT_DISTRICT_OFFICE }, // as in the graph (Story 11.3)
        orderBy: { startDate: "asc" },
        select: {
          id: true, positionId: true, startDate: true, endDate: true, startDateApproximate: true, mechanism: true,
          position: { select: { id: true, title: true, institution: { select: { id: true, name: true } } } },
        },
      },
      candidacies: {
        where: CONTESTED,
        orderBy: { election: { year: "desc" } },
        select: { ...candidacySelect, result: true, updatedAt: true, jurisdiction: { select: { id: true, name: true } } },
      },
    },
  });
  const s = await loadSuppressions(["Person", "Tenure", "Position", "Institution", "PoliticalParty", ...AFFIDAVIT_ENTITIES]);
  const visible = withSuppression(s, "Person", found);
  if (!visible || (!visible.tenures.length && (await gatedPeople(id)).length)) return null; // known only by a closed District term
  const person = {
    ...visible,
    party: withSuppression(s, "PoliticalParty", visible.party),
    // A Tenure is shown with its Office's title and Institution name, so a hidden Office or Institution hides it too.
    tenures: withSuppression(s, "Tenure", visible.tenures)
      .filter((t) => !s.has("Position", t.position.id) && !s.has("Institution", t.position.institution.id))
      .map((t) => ({
        ...t,
        position: { ...withSuppression(s, "Position", t.position)!, institution: withSuppression(s, "Institution", t.position.institution)! },
      })),
  };

  // No result yet: neither won nor lost, so not listed.
  const candidacies = withSuppression(s, "CandidateRecord", visible.candidacies).filter((c) => c.result && !s.has("Jurisdiction", c.jurisdiction.id));

  const { source, ...declared } = withAffidavits ? latestAffidavit(s, visible.candidacies) : { assets: null, criminalCases: null, source: null };

  const at = new Date(date);
  // Built per Office so holder and Institution window match the Office route; drop where they disagree.
  const offices = await Promise.all(
    person.tenures
      .filter((t, i, all) => isActiveOn(t, at) && all.findIndex((u) => u.positionId === t.positionId && isActiveOn(u, at)) === i)
      .map((t) => getOfficeProfile(t.positionId, date)),
  );
  return {
    id: person.id, name: person.name, photoUrl: person.photoUrl,
    partyAbbreviation: person.party?.abbreviation ?? null,
    tenures: person.tenures.map((t) => ({
      positionId: t.positionId, positionTitle: t.position.title, institutionName: t.position.institution.name,
      startDate: ymd(t.startDate), endDate: t.endDate ? ymd(t.endDate) : null,
      startDateApproximate: t.startDateApproximate, mechanism: t.mechanism,
    })),
    currentOffices: offices.filter((o): o is OfficeProfile => typeof o === "object" && o?.holder?.personId === person.id),
    accountability: {
      ...declared,
      elections: candidacies.map((c) => ({ constituency: c.jurisdiction.name, year: c.election.year, result: c.result! })),
      electionsUpdatedAt: candidacies.length > 0
        ? ymd(new Date(Math.max(...candidacies.map((c) => c.updatedAt.getTime()))))
        : null,
      source: source ?? ACCOUNTABILITY_SOURCE, electionsSource: ELECTIONS_SOURCE,
    },
    source: PERSON_SOURCE,
  };
}
