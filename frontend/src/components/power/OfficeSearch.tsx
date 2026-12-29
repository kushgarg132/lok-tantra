"use client";

import { useState } from "react";
import { OFFICE_CARDS, type OfficeId } from "@/data/office-cards";
import type { PowerView } from "@/types/views/power";
import { findOffices, holderAt } from "@/lib/power/power-model";
import { Input } from "@/components/ui/Input";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { holderText } from "./OfficeCardButton";

/** Finds an office, or a person in office on the date shown, and selects the card. */
export function OfficeSearch({ view, date, today, onSelect }: { view: PowerView; date: string; today: string; onSelect: (id: OfficeId) => void }) {
  const [q, setQ] = useState("");
  const found = findOffices(q, view, date);
  const pick = (id: OfficeId) => { setQ(""); onSelect(id); };
  return (
    <form
      role="search"
      className="relative w-full sm:max-w-xs"
      onSubmit={(e) => { e.preventDefault(); if (found[0]) pick(found[0].id); }}
      onKeyDown={(e) => { if (e.key === "Escape" && q) { e.preventDefault(); setQ(""); } }}
    >
      <Input label={t("power.search.label")} hideLabel placeholder={t("power.search.label")} className="surface-solid rounded-full px-4" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim() && (
        <div className="surface-solid absolute inset-x-0 top-full z-20 mt-2 rounded-card p-2">
          {found.length ? (
            <ul className="m-0 list-none p-0">
              {found.map(({ id }) => {
                const card = OFFICE_CARDS.find((c) => c.id === id)!;
                const office = view.offices.find((o) => o.id === id);
                return (
                  <li key={id}>
                    <button type="button" onClick={() => pick(id)} className={`min-h-11 w-full cursor-pointer rounded-xl px-3 py-2 text-start hover:bg-chip ${focusRing}`}>
                      <span className="block font-semibold leading-5">{card.name}</span>
                      {office && <span className="block text-sm text-ink-muted">{holderText(card, holderAt(id, office, date, today))}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p role="status" className="m-0 px-3 py-2 text-sm">{t("power.search.empty", { query: q.trim() })}</p>}
        </div>
      )}
    </form>
  );
}
