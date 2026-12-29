import type { ReactNode } from "react";
import type { Provenance } from "@/types/provenance";
import { focusRing } from "@/components/ui/focus";
import { cn } from "@/lib/utils";
import { ProvenanceLine } from "./ProvenanceLine";
import { ReportError } from "./ReportError";
import type { ReportField } from "./report-model";

// The look of a record page (person, Office, place, group): one layout for every person, party and State (CV-NFR-1).
export const page = "mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12";
export const title = "m-0 text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl";
export const link = `text-accent underline underline-offset-4 ${focusRing}`;
export const muted = "m-0 text-ink-muted";
export const list = "m-0 list-none p-0";
export const item = "border-t border-line-soft py-4 first:border-t-0 first:pt-0";
export const cards = "m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3";
export const card = "surface-clear flex min-w-0 flex-col rounded-card p-5";
export const linkGrid = "m-0 grid list-none gap-x-8 p-0 sm:grid-cols-2 lg:grid-cols-4";

/** A section with its heading on the left of its rows on a wide screen, or above them (`wide`, for cards and tables). */
export function RecordSection({ id, heading, wide = false, children }: { id: string; heading: string; wide?: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={cn("mt-10 border-t border-line pt-6", !wide && "lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-x-12 lg:[&>*]:col-start-2 lg:[&>h2]:col-start-1")}>
      <h2 id={id} className="m-0 mb-4 scroll-mt-28 font-display text-2xl font-medium leading-8 tracking-[-0.01em]">{heading}</h2>
      {children}
    </section>
  );
}

/** The last line of a Fact block: where it is from, when we checked, and how to correct it. Never behind a tap (UX-DR26). */
export function FactFoot({ sources, fact, fields, className }: { sources: (Provenance | null)[]; fact: string; fields: ReportField[]; className?: string }) {
  return (
    <div className={cn("mt-1 flex flex-wrap items-center gap-x-4", className)}>
      {sources.map((s) => <ProvenanceLine key={s?.source.id ?? "none"} provenance={s} />)}
      <ReportError fact={fact} fields={fields} />
    </div>
  );
}
