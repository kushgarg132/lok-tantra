import { OFFICE_CARDS, type OfficeId } from "@shared/data/office-cards";
import { BASES, LINK_LABELS } from "@shared/data/hierarchy-links";
import { OFFICE_FACTS, OFFICE_LINKS, type Source } from "@shared/data/office-links";

// The full list of office facts as Markdown, for the owner to read once before release (redesign phase 3).
//   npx tsx scripts/print-office-links.ts > office-links.md

const name = (id: OfficeId) => OFFICE_CARDS.find((c) => c.id === id)!.name;
const cell = (s: string) => s.replace(/\|/g, "\\|");
const cite = (sources: Source[]) => sources.map((s) => `[${s.label}](${s.url}): "${s.quote}"`).join("<br>");

console.log("## Links\n\n| Office | Link | Office | Note | Source |\n|---|---|---|---|---|");
for (const l of OFFICE_LINKS) {
  const dates = [l.start && `from ${l.start}`, l.end && `until ${l.end}`].filter(Boolean).join(", ");
  console.log(`| ${name(l.from)} | ${l.kind.replace("-", " ")} | ${name(l.to)} | ${cell([l.note, dates].filter(Boolean).join(" "))} | ${cell(cite([l.source, ...(l.also ?? [])]))} |`);
}
for (const [title, pick] of [["Removal", "removal"], ["Term", "term"]] as const) {
  console.log(`\n## ${title}\n\n| Office | Text | Source |\n|---|---|---|`);
  for (const c of OFFICE_CARDS) console.log(`| ${c.name} | ${cell(OFFICE_FACTS[c.id][pick].text)} | ${cell(cite(OFFICE_FACTS[c.id][pick].sources))} |`);
}
console.log("\n## The office exists from\n\n| Office | Date | Source |\n|---|---|---|");
for (const c of OFFICE_CARDS) console.log(`| ${c.name} | ${OFFICE_FACTS[c.id].existsFrom.date} | ${cell(cite([OFFICE_FACTS[c.id].existsFrom.source]))} |`);

console.log(`\n## Hierarchy lines\n\n${Object.values(LINK_LABELS).map((l) => `- ${l}`).join("\n")}\n\n| For | Source |\n|---|---|`);
for (const [id, source] of Object.entries(BASES)) console.log(`| ${id} | ${cell(cite([source]))} |`);
