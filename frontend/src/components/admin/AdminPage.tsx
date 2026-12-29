import type { ReactNode } from "react";
import { title as heading } from "@/components/ui/page";

/** Heading, one line of help, and the screen. */
export function AdminPage({ title, lead, children }: { title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <>
      <h1 className={heading}>{title}</h1>
      <p className="m-0 mt-3 max-w-[72ch] text-ink-muted">{lead}</p>
      <div className="mt-8 grid grid-cols-1 gap-8">{children}</div>
    </>
  );
}
