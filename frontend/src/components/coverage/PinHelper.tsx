"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { PinLookupResult } from "@/types/people-search";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { focusRing } from "@/components/ui/focus";
import { apiFetch } from "@/lib/api/client";
import { t } from "@/lib/i18n";
import { ProvenanceLine } from "./ProvenanceLine";

/** "110 001" is how many people write it. */
export const cleanPin = (v: string) => v.replace(/[\s-]/g, "");
const PIN = /^[1-9]\d{5}$/;

export type PinState = { status: "idle" | "malformed" | "loading" | "error" } | { status: "done"; result: PinLookupResult };

/** UX-DR32, Story 12.10: a PIN gives the constituencies its area lies in; opening one is the user's choice, never ours. */
export function PinHelper() {
  const [value, setValue] = useState("");
  const [state, setState] = useState<PinState>({ status: "idle" });
  const latest = useRef(0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const pin = cleanPin(value);
    const mine = ++latest.current;
    if (!PIN.test(pin)) return setState({ status: "malformed" });
    setState({ status: "loading" });
    try {
      const result = await apiFetch<PinLookupResult>(`/api/places/lookup?pin=${pin}`);
      if (latest.current === mine) setState({ status: "done", result });
    } catch {
      if (latest.current === mine) setState({ status: "error" });
    }
  }

  return (
    <section aria-labelledby="pin-helper" className="mb-10">
      <h2 id="pin-helper" className="m-0 mb-3 font-display text-xl font-semibold">{t("pin.title")}</h2>
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <Input label={t("pin.label")} value={value} onChange={(e) => setValue(e.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={10} aria-describedby="pin-status" aria-invalid={state.status === "malformed" || undefined} />
        </div>
        <Button type="submit" disabled={state.status === "loading"}>{t("pin.find")}</Button>
      </form>
      <PinResults state={state} />
    </section>
  );
}

export function PinResults({ state }: { state: PinState }) {
  const result = state.status === "done" ? state.result : null;
  const status = state.status === "malformed" ? t("pin.malformed") : state.status === "loading" ? t("pin.loading") : state.status === "error" ? t("pin.error")
    : result ? (result.results.length ? t("pin.pick", { pin: result.pin }) : t("pin.unknown", { pin: result.pin })) : "";
  return (
    <div className="mt-3">
      <p id="pin-status" role="status" aria-live="polite" className="m-0">{status}</p>
      {result && result.results.length > 0 && (
        <>
          <ul className="m-0 mt-2 flex list-none flex-col p-0">
            {result.results.map((r) => (
              <li key={r.code} className="border-b border-line-soft py-2">
                <Link href={`/place/${r.code}`} className={`inline-flex min-h-11 items-center underline ${focusRing}`}>{r.name}{r.parent && `, ${r.parent.name}`}</Link>
                {result.results.length > 1 && <span className="block text-sm text-ink-muted">{t("pin.share", { n: r.share })}</span>}
              </li>
            ))}
          </ul>
          <p className="m-0 mt-3 text-sm text-ink-muted">{t("pin.note")}</p>
          <ProvenanceLine provenance={result.provenance} className="mt-1" />
        </>
      )}
    </div>
  );
}
