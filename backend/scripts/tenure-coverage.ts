import "@/env";
import { writeFileSync } from "fs";
import { join } from "path";
import { prisma } from "@/lib/db";
import { OFFICE_QIDS } from "@/lib/updater/adapters/wikidata-offices";
import { GAP_DAYS, gapsAndOverlaps, type Span } from "@/lib/updater/coverage";

// Story 5.4 AC 5: per mapped Office, tenure count, earliest start, current holder, gaps over 30 days and overlaps.
// Usage: npm run report:tenures -w backend [-- <output path>]

const NO_SOURCE = ["Attorney General of India", "Chairman of the Union Public Service Commission"];
const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function main() {
  const out = process.argv[2] ?? join(__dirname, "../../_bmad-output/implementation-artifacts/tenure-coverage-report.md");
  const mapped = await prisma.externalId.findMany({ where: { system: "wikidata", entityType: "position" }, select: { value: true, entityId: true } });
  const byQid = new Map(mapped.map((m) => [m.value, m.entityId]));
  const lines = [
    "# Tenure coverage report (Story 5.4)", "",
    `Generated ${new Date().toISOString()} from the \`wikidata-offices\` feed. Gaps over ${GAP_DAYS} days between consecutive tenures; an open tenure runs to today.`, "",
    "| Office | QID | Tenures | Earliest start | Current holder | Gaps > 30 days | Overlaps |", "|---|---|---|---|---|---|---|",
  ];
  for (const o of OFFICE_QIDS) {
    const positionId = byQid.get(o.qid);
    if (!positionId) { lines.push(`| ${o.title} | ${o.qid} | not mapped | | | | |`); continue; }
    const rows = await prisma.tenure.findMany({ where: { positionId }, select: { startDate: true, endDate: true, startDateApproximate: true, person: { select: { name: true } } } });
    const spans: Span[] = rows.map((r) => ({ name: r.person.name, start: r.startDate, end: r.endDate, approximate: r.startDateApproximate }));
    const { gaps, overlaps } = gapsAndOverlaps(spans);
    const earliest = spans.length ? spans.reduce((a, b) => (b.start < a.start ? b : a)) : null;
    const current = spans.filter((s) => !s.end).map((s) => s.name).join(", ") || "none";
    lines.push(`| ${o.title} | ${o.qid} | ${spans.length} | ${earliest ? `${ymd(earliest.start)}${earliest.approximate ? " (approx.)" : ""}` : "none"} | ${current} | ${gaps.join("<br>") || "none"} | ${overlaps.join("<br>") || "none"} |`);
  }
  lines.push("", "## Offices with no source", "", ...NO_SOURCE.map((t) => `- ${t}: no Wikidata office item with position-held data (checked 2026-12-16).`));

  const review = await prisma.changeProposal.findMany({
    where: { source: "wikidata-offices", status: "NEEDS_REVIEW" }, select: { entityType: true, op: true, matchKey: true, failedChecks: true, sourceUrl: true },
    orderBy: { createdAt: "asc" },
  });
  lines.push("", `## Waiting for review (${review.length})`, "", "Story 5.3 builds the review screen; until then these stay in \`ChangeProposal\`.", "");
  if (review.length) lines.push("| Entity | Op | Key | Failed checks | Source |", "|---|---|---|---|---|",
    ...review.map((r) => `| ${r.entityType} | ${r.op} | \`${r.matchKey}\` | ${r.failedChecks.join(", ")} | ${r.sourceUrl} |`));
  writeFileSync(out, lines.join("\n") + "\n");
  console.log(`wrote ${out}`);
}

if (require.main === module) main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
