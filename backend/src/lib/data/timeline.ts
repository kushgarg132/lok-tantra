import { prisma } from "@/lib/db";
import { loadSuppressions, notHidden, withSuppression } from "@/lib/data/suppression";

// The event description is one or two sentences, so lists keep it; they drop relatedData (JSON) and createdAt.
const LIST_SELECT = {
  id: true, date: true, displayDate: true, title: true, description: true, category: true, significance: true,
} as const;

export async function getTimelineEvents(category?: string) {
  const s = await loadSuppressions(["TimelineEvent"]);
  return withSuppression(s, "TimelineEvent", await prisma.timelineEvent.findMany({
    where: category ? { category } : undefined,
    orderBy: { date: "asc" },
  }));
}

/** GET /timeline: one page plus the total, hidden events left out of both. */
export async function listTimelineEvents(category: string | undefined, limit: number, offset: number) {
  const s = await loadSuppressions(["TimelineEvent"]);
  const where = notHidden(s, "TimelineEvent", category ? { category } : undefined);
  const [rows, total] = await prisma.$transaction([
    prisma.timelineEvent.findMany({ where, select: LIST_SELECT, orderBy: { date: "asc" }, take: limit, skip: offset }),
    prisma.timelineEvent.count({ where }),
  ]);
  return { rows: withSuppression(s, "TimelineEvent", rows), total };
}

/** GET /views/timeline. */
export async function getTimelineViewEvents() {
  const s = await loadSuppressions(["TimelineEvent"]);
  return withSuppression(s, "TimelineEvent", await prisma.timelineEvent.findMany({
    select: { id: true, displayDate: true, title: true, description: true, category: true, significance: true },
    orderBy: { date: "asc" },
  }));
}
