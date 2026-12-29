"use client";

import { OFFICE_CARDS, type OfficeId } from "@/data/office-cards";
import type { PowerView } from "@/types/views/power";
import { findOffices, holderAt } from "@/lib/power/power-model";
import { t } from "@/lib/i18n";
import { FindBox } from "./FindBox";
import { holderText } from "./OfficeCardButton";

/** Finds an office, or a person in office on the date shown, and selects the card. */
export function OfficeSearch({ view, date, today, onSelect }: { view: PowerView; date: string; today: string; onSelect: (id: OfficeId) => void }) {
  return (
    <FindBox
      label={t("power.search.label")}
      empty={(query) => t("power.search.empty", { query })}
      find={(q) => findOffices(q, view, date).map(({ id }) => {
        const card = OFFICE_CARDS.find((c) => c.id === id)!;
        const office = view.offices.find((o) => o.id === id);
        return { id, title: card.name, sub: office ? holderText(card, holderAt(id, office, date, today)) : null };
      })}
      onSelect={(id) => onSelect(id as OfficeId)}
    />
  );
}
