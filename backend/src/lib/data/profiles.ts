import { prisma } from "@/lib/db";
import { resolveOfficeState, resolvePersonActiveTenure } from "@/lib/data/tenure-rules";
import { articlesOf } from "@/lib/services/temporal-graph";
import type { OfficeProfile, PersonProfile } from "@/types/power-explorer";

const OFFICE_SOURCE = "Constitution of India; LokTantra records";
const PERSON_SOURCE = "LokTantra records";
const ACCOUNTABILITY_SOURCE = "ADR/MyNeta";

const ymd = (d: Date) => d.toISOString().slice(0, 10);
// Same basis fields as the graph node (temporal-graph.ts buildTemporalGraph).
const basis = (b: string | null) => ({ constitutionalBasisText: b?.trim() || null, constitutionalArticles: articlesOf(b) });

/** An Office (Position id) with its holder on `date`, else an Institution (Institution id); null when neither. */
export async function getOfficeProfile(id: string, date: string): Promise<OfficeProfile | null> {
  const at = new Date(date);
  const position = await prisma.position.findUnique({
    where: { id },
    select: {
      id: true, title: true, constitutionalBasis: true, powers: true, appointedBy: true, removableBy: true,
      institution: { select: { name: true, establishedOn: true, abolishedOn: true } },
      tenures: {
        select: {
          startDate: true, endDate: true, startDateApproximate: true,
          person: { select: { id: true, name: true, photoUrl: true, party: { select: { abbreviation: true } } } },
        },
      },
    },
  });

  if (position) {
    const { institution: inst } = position;
    // Same rule as the graph node's occupant: tenure rules plus the Institution's existence window.
    const { tenure } = resolveOfficeState(
      position.tenures.map((t) => ({ ...t, positionId: position.id })), position.id, at,
      { establishedOn: inst.establishedOn, abolishedOn: inst.abolishedOn },
    );
    return {
      id: position.id, kind: "office", title: position.title, institutionName: inst.name,
      ...basis(position.constitutionalBasis), powers: position.powers,
      appointedBy: position.appointedBy, removableBy: position.removableBy,
      holder: tenure && {
        personId: tenure.person.id, name: tenure.person.name, photoUrl: tenure.person.photoUrl,
        partyAbbreviation: tenure.person.party?.abbreviation ?? null,
        tenureStartDate: ymd(tenure.startDate), startDateApproximate: tenure.startDateApproximate,
      },
      source: OFFICE_SOURCE,
    };
  }

  const inst = await prisma.institution.findUnique({
    where: { id },
    select: { id: true, name: true, constitutionalBasis: true, powers: true, appointedBy: true, removableBy: true },
  });
  if (!inst) return null;
  return {
    id: inst.id, kind: "institution", title: inst.name, institutionName: null,
    ...basis(inst.constitutionalBasis), powers: inst.powers,
    appointedBy: inst.appointedBy, removableBy: inst.removableBy, holder: null, source: OFFICE_SOURCE,
  };
}

/** A Person with every Tenure (earliest first), accountability data and the Office held on `date`. */
export async function getPersonProfile(id: string, date: string): Promise<PersonProfile | null> {
  const person = await prisma.person.findUnique({
    where: { id },
    select: {
      id: true, name: true, photoUrl: true, assets: true, criminalCases: true, updatedAt: true,
      party: { select: { abbreviation: true } },
      tenures: {
        orderBy: { startDate: "asc" },
        select: {
          positionId: true, startDate: true, endDate: true, startDateApproximate: true, mechanism: true,
          position: { select: { title: true, institution: { select: { name: true } } } },
        },
      },
      elections: {
        select: { isWinner: true, constituency: { select: { name: true } }, election: { select: { year: true } } },
      },
    },
  });
  if (!person) return null;

  const active = resolvePersonActiveTenure(person.tenures, new Date(date));
  return {
    id: person.id, name: person.name, photoUrl: person.photoUrl,
    partyAbbreviation: person.party?.abbreviation ?? null,
    tenures: person.tenures.map((t) => ({
      positionId: t.positionId, positionTitle: t.position.title, institutionName: t.position.institution.name,
      startDate: ymd(t.startDate), endDate: t.endDate ? ymd(t.endDate) : null,
      startDateApproximate: t.startDateApproximate, mechanism: t.mechanism,
    })),
    currentOffice: active ? await getOfficeProfile(active.positionId, date) : null,
    accountability: {
      assets: person.assets ?? null, criminalCases: person.criminalCases ?? null,
      elections: person.elections.map((e) => ({
        constituency: e.constituency.name, year: e.election.year, result: e.isWinner ? "won" : "lost",
      })),
      source: ACCOUNTABILITY_SOURCE, updatedAt: ymd(person.updatedAt),
    },
    source: PERSON_SOURCE,
  };
}
