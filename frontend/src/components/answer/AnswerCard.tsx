"use client";

import { useId, useState } from "react";
import type { AnswerBlock, AnswerCard as Card, AnswerCitation } from "@/types/answer-card";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { focusRing, labelCaps, motionColors } from "@/components/ui/focus";
import { exploreHref, provenanceLine } from "./answer-model";
export { AnswerCardSkeleton } from "./AnswerCardSkeleton";
import { RelationBlock } from "./blocks/RelationBlock";
import { ArticleBlock } from "./blocks/ArticleBlock";
import { TimelineBlock } from "./blocks/TimelineBlock";
import { StatBlock } from "./blocks/StatBlock";
import { CompareBlock } from "./blocks/CompareBlock";
import { HolderBlock } from "./blocks/HolderBlock";
import { RecordBlock } from "./blocks/RecordBlock";
import { TableBlock } from "./blocks/TableBlock";
import { ProvenanceLine } from "@/components/coverage/ProvenanceLine";

function Block({ block }: { block: AnswerBlock }) {
  switch (block.type) {
    case "relation": return <RelationBlock block={block} />;
    case "article": return <ArticleBlock block={block} />;
    case "timeline": return <TimelineBlock block={block} />;
    case "stat": return <StatBlock block={block} />;
    case "compare": return <CompareBlock block={block} />;
    case "holder": return <HolderBlock block={block} />;
    case "record": return <RecordBlock block={block} />;
    case "table": return <TableBlock block={block} />;
  }
}

const chipCls = `min-h-11 cursor-pointer rounded-chip border border-line-soft bg-chip px-2 text-cite aria-expanded:border-line ${labelCaps} ${motionColors} ${focusRing}`;

/** Each chip opens its text in place: a card also shows inside the search dialog, where an overlay would be out of reach. */
function Citations({ citations }: { citations: AnswerCitation[] }) {
  const id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const c = citations.find((x) => x.ref === open);
  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        {citations.map((x) => (
          <button key={x.ref} type="button" className={chipCls} aria-expanded={x.ref === open} aria-controls={x.ref === open ? id : undefined} onClick={() => setOpen(x.ref === open ? null : x.ref)}>{x.label}</button>
        ))}
      </div>
      {c && (
        <div id={id} className="mt-2 border-l-2 border-line pl-3">
          <p className="m-0 font-body text-sm text-ink">{c.text}</p>
          <p className="m-0 mt-2 text-xs text-ink-muted">{c.source}</p>
        </div>
      )}
    </div>
  );
}

export function AnswerCard({ card, onFollowUp, onShare }: { card: Card; onFollowUp: (q: string) => void; onShare?: () => void }) {
  const href = exploreHref(card);
  return (
    <article className="rounded-card border border-line bg-surface p-4 font-body text-ink">
      <div className={`flex justify-between ${labelCaps}`}>
        <span className="text-ink-muted">{t("card.answer")}</span>
        <span className="text-accent">{card.citations[0]?.label}</span>
      </div>
      <h2 className="m-0 mt-2 font-display text-[26px] font-semibold leading-[1.15] md:text-[32px]">{card.shortAnswer}</h2>
      <div className="mt-4"><Block block={card.block} /></div>
      {card.sources?.map((p, i) => <ProvenanceLine key={i} provenance={p} className="mt-2" />)}
      {card.why && <details className="mt-4">
        <summary className={`cursor-pointer ${labelCaps} ${focusRing}`}>{t("card.why")}</summary>
        <p className="m-0 mt-2 text-sm">{card.why}</p>
      </details>}
      {card.citations.length > 0 && <Citations citations={card.citations} />}
      <p className="m-0 mt-4 border-b border-line-soft pb-3 text-xs text-ink-muted">{provenanceLine(card)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button href={href}>{t(href.startsWith("/power") ? "card.seeInPower" : "card.explore")}</Button>
        <Button variant="secondary" onClick={onShare}>{t("share.button")}</Button>
      </div>
      {card.followUps.length > 0 && (
        <div className="mt-4">
          <p className={`m-0 mb-2 text-ink-muted ${labelCaps}`}>{t("ask.followUps")}</p>
          <div className="flex flex-wrap gap-2">
            {card.followUps.map((q) => (
              <button key={q} type="button" onClick={() => onFollowUp(q)} className={`min-h-11 cursor-pointer rounded-chip border border-line bg-surface px-3 text-sm text-ink hover:bg-chip ${motionColors} ${focusRing}`}>{q}</button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
