"use client";

import { useId } from "react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { t } from "@/lib/i18n";

export const THEME_OPTIONS = [
  { value: "system", label: "theme.system" },
  { value: "light", label: "theme.light" },
  { value: "dark", label: "theme.dark" },
] as const;

/** System, Light or Dark, as three native radios. */
export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  const name = useId();
  return (
    <fieldset className="m-0 flex min-w-0 items-center gap-1 border-0 p-0">
      <legend className="float-left mr-2 p-0">{t("theme.label")}</legend>
      {THEME_OPTIONS.map((o) => (
        <label
          key={o.value}
          className="flex min-h-11 cursor-pointer items-center rounded-full px-3 transition-colors duration-(--dur-fast) hover:bg-chip has-checked:bg-chip has-checked:font-semibold has-checked:text-ink has-focus-visible:outline-solid has-focus-visible:outline-2 has-focus-visible:outline-accent"
        >
          <input type="radio" name={name} value={o.value} checked={theme === o.value} onChange={() => setTheme(o.value)} className="sr-only" />
          {t(o.label)}
        </label>
      ))}
    </fieldset>
  );
}
