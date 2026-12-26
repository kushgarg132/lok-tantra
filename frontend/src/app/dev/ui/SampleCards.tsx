"use client";

import type { AnswerBlock, AnswerCard as Card } from "@/types/answer-card";
import { AnswerCard } from "@/components/answer/AnswerCard";

const blocks: AnswerBlock[] = [
  { type: "relation", nodes: [{ id: "p", label: "Person", kind: "person" }, { id: "o", label: "Office", kind: "office" }, { id: "i", label: "Body", kind: "institution" }],
    edges: [{ from: "p", to: "o", label: "holds" }, { from: "o", to: "i", label: "heads" }] },
  { type: "article", ref: "Art. 74", quote: "There shall be a Council of Ministers to aid and advise the President.", highlight: "Council of Ministers" },
  { type: "timeline", events: [{ date: "1950", label: "Constitution in force" }, { date: "1975", label: "Emergency", approximate: true }] },
  { type: "stat", value: "543", unit: "seats", label: "Lok Sabha elected members" },
  { type: "compare", unit: "seats", items: [{ label: "A", value: 240 }, { label: "B", value: 99 }, { label: "C", value: 0 }] },
  { type: "holder", office: { id: "o", title: "Sample Office" }, vacant: null, beta: true,
    holders: [{ name: "Sample Person", slug: "p", since: "2024-06-04", sinceApproximate: false, stale: true }] },
  { type: "record", kind: "place", id: "IN-XX", title: "Sample State", href: "/place/IN-XX", more: 3, rows: [
    { label: "Governor of Sample State", value: "Sample Person", href: "/o/g", from: "2024-06-04", fromApproximate: false, to: null, stale: true },
    { label: "Chief Minister of Sample State", value: "Another Person", href: "/o/cm", from: "2019-05-23", fromApproximate: true, to: "2024-06-04", stale: false }] },
];

export function SampleCards() {
  return (
    <div className="flex flex-col gap-6 bg-bg p-6">
      {blocks.map((block) => {
        const card: Card = {
          slug: block.type, question: "Sample question", shortAnswer: `Sample ${block.type} answer.`, block,
          why: "Because the sources say so.", followUps: ["What next?"],
          citations: [{ ref: "c1", label: "Art. 74", text: "Cited text.", source: "Constitution of India" }],
          provenance: { asOf: "2026-12-15", sources: ["Constitution"], neutralityChecked: true },
        };
        return <AnswerCard key={block.type} card={card} onFollowUp={() => {}} />;
      })}
    </div>
  );
}
