import type { Neo4jSyncEvent } from "@/types/power-explorer";

export type TenureFields = {
  id: string;
  personId: string;
  positionId: string;
  startDate: Date;
  endDate: Date | null;
  startDateApproximate: boolean;
  mechanism: string | null;
};

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export function buildTenureEvent(action: "upsert", tenure: TenureFields): Neo4jSyncEvent;
export function buildTenureEvent(action: "delete", tenure: { id: string }): Neo4jSyncEvent;
export function buildTenureEvent(action: "upsert" | "delete", tenure: TenureFields | { id: string }): Neo4jSyncEvent {
  const event: Neo4jSyncEvent = { action, entityType: "tenure", entityId: tenure.id, timestamp: new Date().toISOString() };
  if (action === "upsert") {
    const t = tenure as TenureFields;
    event.data = {
      personId: t.personId,
      positionId: t.positionId,
      startDate: isoDate(t.startDate),
      endDate: t.endDate ? isoDate(t.endDate) : null,
      startDateApproximate: t.startDateApproximate,
      mechanism: t.mechanism,
    };
  }
  return event;
}
