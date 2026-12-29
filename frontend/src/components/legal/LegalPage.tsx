import type { ReactNode } from "react";
import Link from "next/link";
import { focusRing } from "@/components/ui/focus";
import { page, title as heading } from "@/components/ui/page";
import { t, type MessageKey } from "@/lib/i18n";
import { grievanceEmail, LEGAL_UPDATED } from "./grievance";

export type LegalSection = { h: MessageKey; ps?: MessageKey[]; list?: MessageKey[]; children?: ReactNode };

const link = `text-accent underline underline-offset-4 ${focusRing}`;

/** Shared layout of /terms, /privacy and /takedown (Story 13.7): static text from the messages, no API read. */
export function LegalPage({ title, lead, sections }: { title: MessageKey; lead: MessageKey; sections: LegalSection[] }) {
  return (
    <article className={page}>
      <h1 className={heading}>{t(title)}</h1>
      <p className="m-0 mt-3 text-ink-muted">{t("legal.updated", { date: LEGAL_UPDATED })}</p>
      {/* Until the owner's legal sign-off (Story 13.10 gate): says so on every legal page (13.7 review). */}
      <p role="note" className="surface-clear m-0 mt-6 max-w-[68ch] rounded-card p-5">{t("legal.draft")}</p>
      <p className="m-0 mt-6 max-w-[68ch] text-lg">{t(lead)}</p>
      {sections.map((s) => (
        <section key={s.h} aria-labelledby={s.h} className="mt-10 border-t border-line pt-6 lg:grid lg:grid-cols-[17rem_minmax(0,68ch)] lg:gap-x-12">
          <h2 id={s.h} className="m-0 mb-2 font-display text-2xl font-medium tracking-[-0.01em]">{t(s.h)}</h2>
          <div className="[&>*:first-child]:mt-0">
          {s.ps?.map((p) => <p key={p} className="m-0 mt-2">{t(p)}</p>)}
          {s.list && <ul className="m-0 mt-2 list-disc pl-5">{s.list.map((li) => <li key={li} className="mt-1">{t(li)}</li>)}</ul>}
          {s.children}
          </div>
        </section>
      ))}
    </article>
  );
}

/** The grievance contact from NEXT_PUBLIC_GRIEVANCE_EMAIL, or the "being set up" text with what to do meanwhile. */
export function GrievanceContact({ pending }: { pending: "takedown" | "noChannel" }) {
  const email = grievanceEmail();
  if (email) {
    // Split the message at {email} so the address becomes a link wherever a translation puts it.
    const [before, after] = t("legal.grievance.email", { email: "\u0000" }).split("\u0000");
    return <p className="m-0 mt-2">{before}<a href={`mailto:${email}`} className={link}>{email}</a>{after}</p>;
  }
  return (
    <p className="m-0 mt-2">
      {t("legal.grievance.pending")}{" "}
      {pending === "takedown"
        ? <Link href="/takedown" className={link}>{t("legal.grievance.pendingTakedown")}</Link>
        : t("legal.grievance.pendingNoChannel")}
    </p>
  );
}
