import { checkAdapter } from "../contract";
import type { SourceAdapter } from "../types";
import { activity } from "./activity";
import { affidavits } from "./affidavits";
import { districtOfficers } from "./district-officers";
import { eciResults } from "./eci-results";
import { eciStats } from "./eci-stats";
import { districtConstituencies } from "./district-constituencies";
import { commonsPhotos } from "./commons-photos";
import { councilMembers } from "./council-members";
import { handEntry } from "./hand-entry";
import { indiaCode } from "./india-code";
import { judges } from "./judges";
import { lgd } from "./lgd";
import { myneta } from "./myneta";
import { prsBills } from "./prs-bills";
import { rajyaSabha } from "./rajya-sabha";
import { sansadLs } from "./sansad-ls";
import { sansadLsHistory } from "./sansad-ls-history";
import { stateOffices } from "./state-offices";
import { stateRosters } from "./state-rosters";
import { unionBodies } from "./union-bodies";
import { unionMinisters } from "./union-ministers";
import { wikidataOffices } from "./wikidata-offices";
import { sciJudgments } from "./sci-judgments";

// Every adapter the worker schedules (Story 5.2).
export const ADAPTERS: readonly SourceAdapter[] = [wikidataOffices, sansadLs, sansadLsHistory, rajyaSabha, activity, handEntry, myneta,
  indiaCode, // Story 5.9
  sciJudgments, // Story 5.11
  prsBills, // Story 5.8
  unionMinisters, // Story 9.4
  ...stateRosters, // Story 9.5: one per State config
  unionBodies, // Story 9.7
  ...judges, // Story 9.9: one per court config
  eciResults, // Story 10.7
  affidavits, // Story 10.10
  eciStats, // Stories 10.8, 10.9
  lgd, // Story 11.1
  districtConstituencies, // Story 11.2
  ...stateOffices, // Story 9.10: one per State or UT
  ...councilMembers, // Story 10.12: one per State with a Legislative Council
  commonsPhotos, // Redesign phase 4a
  ...districtOfficers, // Stories 11.4, 11.5: one per State or UT
];

if (new Set(ADAPTERS.map((a) => a.id)).size !== ADAPTERS.length) throw new Error("duplicate SourceAdapter id in ADAPTERS");
ADAPTERS.forEach(checkAdapter);
