import type { ReactNode } from "react";
import Link from "next/link";
import type { Sourced } from "@/data/courts";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

export const link = `text-accent underline underline-offset-4 ${focusRing}`;

/** Where a fact comes from: an Article opens in our reader, anything else at its source. */
export const SourceLine = ({ source }: { source: Sourced }) => (
  <p className="m-0 mt-1 text-sm text-ink-muted">
    {t("courts.source")}: {source.article
      ? <Link href={`/constitution?article=${encodeURIComponent(source.article)}`} className={`inline-block py-2.5 ${link}`}>{source.label}</Link>
      : <a href={source.url} className={`inline-block py-2.5 ${link}`}>{source.label}</a>}
  </p>
);

export const Section = ({ id, title, lead, children }: { id: string; title: string; lead: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="mt-16 md:mt-24">
    <h2 id={id} className="m-0 scroll-mt-28 font-display text-2xl font-medium tracking-[-0.02em] md:text-3xl">{title}</h2>
    <p className="m-0 mt-2 max-w-[65ch]">{lead}</p>
    {children}
  </section>
);

export const PageHead = ({ title, lead, children }: { title: string; lead: string; children: ReactNode }) => (
  <>
    <h1 className="m-0 max-w-[18ch] text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{title}</h1>
    <p className="m-0 mt-3 max-w-[60ch] text-lg">{lead}</p>
    <div className="mt-5">{children}</div>
  </>
);

/** Steps on one line, in order. */
export const Ladder = ({ children }: { children: ReactNode }) => <ol className="m-0 mt-6 list-none border-l-2 border-line p-0">{children}</ol>;
export const Step = ({ title, children }: { title: string; children: ReactNode }) => (
  <li className="relative pb-7 pl-7 last:pb-0">
    <span aria-hidden="true" className="absolute -left-[7px] top-[7px] h-3 w-3 rounded-full bg-accent" />
    <h3 className="m-0 text-lg font-semibold leading-6">{title}</h3>
    {children}
  </li>
);
