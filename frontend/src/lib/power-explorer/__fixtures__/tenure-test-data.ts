import type { TenureSummary } from "@/types/power-explorer";

// Shared parity fixture (Architecture §5.1, Story 3.2): the client resolver (frontend) and the server's
// buildTemporalGraph (backend/src/lib/data/__tests__/temporal-parity.test.ts) must both pass every case.

const t = (positionId: string, personId: string, startDate: string, endDate: string | null, startDateApproximate = false): TenureSummary => ({
  positionId, personId, personName: `Person ${personId}`, photoUrl: null, partyAbbreviation: null,
  startDate, endDate, startDateApproximate, mechanism: null,
});

export const tenures: TenureSummary[] = [
  t("pos-pm", "a", "2004-05-22", "2014-05-25"),
  t("pos-pm", "b", "2014-05-26", null),
  t("pos-gap", "c", "2001-01-01", "2001-12-31"),
  t("pos-gap", "d", "2003-01-01", null),
  t("pos-overlap", "e", "2005-01-01", null),
  t("pos-overlap", "f", "2006-01-01", null),
  t("pos-new", "g", "2005-01-01", null),
  t("pos-gone", "h", "2005-01-01", null),
  // Approximate start (a year known, day not): the stored date is used as is, the flag changes no rule.
  t("pos-approx", "i", "1950-01-01", "1952-03-31", true),
];

/** Existence windows by position (YYYY-MM-DD); a position without one has an unknown window. */
export const windows: Record<string, { establishedOn: string | null; abolishedOn: string | null }> = {
  "pos-new": { establishedOn: "2000-01-01", abolishedOn: null },
  "pos-gone": { establishedOn: null, abolishedOn: "2010-12-31" },
};

/** Every position the cases query, including one with no tenures at all. */
export const positionIds = ["pos-pm", "pos-gap", "pos-overlap", "pos-new", "pos-gone", "pos-approx", "pos-empty"];

export type OfficeStateName = "occupied" | "vacant" | "not-established" | "discontinued";
export interface TenureCase { rule: string; date: string; positionId: string; expectedPersonId: string | null; expectedState: OfficeStateName }

export const cases: TenureCase[] = [
  { rule: "1 start inclusive", date: "2014-05-26", positionId: "pos-pm", expectedPersonId: "b", expectedState: "occupied" },
  { rule: "2 end inclusive", date: "2014-05-25", positionId: "pos-pm", expectedPersonId: "a", expectedState: "occupied" },
  { rule: "1 first day", date: "2004-05-22", positionId: "pos-pm", expectedPersonId: "a", expectedState: "occupied" },
  { rule: "3 gap is vacant", date: "2002-06-01", positionId: "pos-gap", expectedPersonId: null, expectedState: "vacant" },
  { rule: "2 end day of gap tenure", date: "2001-12-31", positionId: "pos-gap", expectedPersonId: "c", expectedState: "occupied" },
  { rule: "4 before earliest", date: "2000-01-01", positionId: "pos-gap", expectedPersonId: null, expectedState: "not-established" },
  { rule: "5 overlap latest start wins", date: "2007-01-01", positionId: "pos-overlap", expectedPersonId: "f", expectedState: "occupied" },
  { rule: "5 overlap, before the later start", date: "2005-06-01", positionId: "pos-overlap", expectedPersonId: "e", expectedState: "occupied" },
  { rule: "3 no tenures at all", date: "2020-01-01", positionId: "pos-empty", expectedPersonId: null, expectedState: "vacant" },
  { rule: "window: before establishedOn", date: "1999-12-31", positionId: "pos-new", expectedPersonId: null, expectedState: "not-established" },
  { rule: "window: established but before first tenure", date: "2002-01-01", positionId: "pos-new", expectedPersonId: null, expectedState: "vacant" },
  { rule: "window: after abolishedOn", date: "2011-01-01", positionId: "pos-gone", expectedPersonId: null, expectedState: "discontinued" },
  { rule: "window: abolished day inclusive", date: "2010-12-31", positionId: "pos-gone", expectedPersonId: "h", expectedState: "occupied" },
  { rule: "approximate: start day counts", date: "1950-01-01", positionId: "pos-approx", expectedPersonId: "i", expectedState: "occupied" },
  { rule: "approximate: day before start", date: "1949-12-31", positionId: "pos-approx", expectedPersonId: null, expectedState: "not-established" },
  { rule: "approximate: day after end", date: "1952-04-01", positionId: "pos-approx", expectedPersonId: null, expectedState: "vacant" },
  { rule: "2 open end runs on", date: "2099-01-01", positionId: "pos-pm", expectedPersonId: "b", expectedState: "occupied" },
  { rule: "1 handover: day before the successor", date: "2014-05-24", positionId: "pos-pm", expectedPersonId: "a", expectedState: "occupied" },
];
