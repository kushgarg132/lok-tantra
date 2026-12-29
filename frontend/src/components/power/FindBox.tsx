"use client";

import { useState } from "react";
import { Input } from "@/components/ui/Input";
import { focusRing } from "@/components/ui/focus";

export interface Found { id: string; title: string; sub: string | null }

/** A search field with its results under it. Enter takes the first, Escape clears. */
export function FindBox({ label, empty, find, onSelect }: { label: string; empty: (query: string) => string; find: (query: string) => Found[]; onSelect: (id: string) => void }) {
  const [q, setQ] = useState("");
  const found = q.trim() ? find(q) : [];
  const pick = (id: string) => { setQ(""); onSelect(id); };
  return (
    <form
      role="search"
      className="relative w-full sm:max-w-xs"
      onSubmit={(e) => { e.preventDefault(); if (found[0]) pick(found[0].id); }}
      onKeyDown={(e) => { if (e.key === "Escape" && q) { e.preventDefault(); setQ(""); } }}
    >
      <Input label={label} hideLabel placeholder={label} className="surface-solid rounded-full px-4" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim() && (
        <div className="surface-solid absolute inset-x-0 top-full z-20 mt-2 rounded-card p-2">
          {found.length ? (
            <ul className="m-0 list-none p-0">
              {found.map((f) => (
                <li key={f.id}>
                  <button type="button" onClick={() => pick(f.id)} className={`min-h-11 w-full cursor-pointer rounded-xl px-3 py-2 text-start hover:bg-chip ${focusRing}`}>
                    <span className="block font-semibold leading-5">{f.title}</span>
                    {f.sub && <span className="block text-sm text-ink-muted">{f.sub}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p role="status" className="m-0 px-3 py-2 text-sm">{empty(q.trim())}</p>}
        </div>
      )}
    </form>
  );
}
