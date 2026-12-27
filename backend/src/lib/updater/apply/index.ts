import { activityApplier } from "./activity";
import { affidavitApplier } from "./affidavit";
import { actApplier } from "./act";
import { billApplier } from "./bill";
import { candidateRecordApplier } from "./candidate-record";
import { constituencyApplier } from "./constituency";
import { districtApplier } from "./district";
import { districtConstituencyApplier } from "./district-constituency";
import { personApplier } from "./person";
import { portfolioApplier } from "./portfolio";
import { tenureApplier } from "./tenure";
import { vacancyApplier } from "./vacancy";
import type { EntityApplier } from "./types";
import { caseApplier } from "./case";

// Appliers that touch the graph publish Neo4jSyncEvent in afterCommit (Architecture §5.4).
const APPLIERS: Record<string, EntityApplier> = { person: personApplier, tenure: tenureApplier, vacancy: vacancyApplier, activity: activityApplier };
APPLIERS.act = actApplier; // Story 5.9
APPLIERS.case = caseApplier; // Story 5.11
APPLIERS.bill = billApplier; // Story 5.8
APPLIERS.portfolio = portfolioApplier; // Story 9.4
APPLIERS.affidavit = affidavitApplier; // Story 10.4
APPLIERS.candidateRecord = candidateRecordApplier; // Story 10.7
APPLIERS.constituency = constituencyApplier; // Story 10.8
APPLIERS.district = districtApplier; // Story 11.1
APPLIERS.district_constituency = districtConstituencyApplier; // Story 11.2

export function applierFor(entityType: string): EntityApplier {
  const a = APPLIERS[entityType];
  if (!a) throw new Error(`no applier for entity type "${entityType}"`);
  return a;
}
