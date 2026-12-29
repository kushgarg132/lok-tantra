"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { pinResult, pinState, type PinResult } from "./home-model";

/** Who represents you: the Lok Sabha member, or members, of a PIN code. */
export function PinLookup() {
  const id = useId();
  const [pin, setPin] = useState("");
  const [hint, setHint] = useState<ReturnType<typeof pinState>["hint"]>(null);
  const [result, setResult] = useState<PinResult | { kind: "loading" } | null>(null);
  const latest = useRef(0); // a slow reply must not replace a newer one

  async function find(e: FormEvent) {
    e.preventDefault();
    const { digits, hint: problem } = pinState(pin);
    const n = ++latest.current;
    setHint(problem);
    if (problem) return setResult(null);
    setResult({ kind: "loading" });
    const reply = await fetch(`/api/representatives/discover?pincode=${digits}`)
      .then(async (r) => pinResult(r.status, await r.json()))
      .catch((): PinResult => ({ kind: "error" }));
    if (n === latest.current) setResult(reply);
  }

  return (
    <section aria-labelledby={`${id}-title`} className="surface-clear rounded-card p-5">
      <h2 id={`${id}-title`} className="m-0 font-display text-2xl font-medium tracking-[-0.01em]">{t("home.pin.title")}</h2>
      <p className="m-0 mt-2 text-ink-muted">{t("home.pin.lead")}</p>
      <form onSubmit={find} noValidate className="mt-4 flex gap-2">
        <div className="min-w-0 flex-1">
          <Input
            label={t("home.pin.label")} hideLabel placeholder={t("home.pin.label")} inputMode="numeric" autoComplete="postal-code" maxLength={10}
            aria-invalid={hint ? true : undefined} aria-describedby={hint ? `${id}-hint` : undefined}
            value={pin} onChange={(e) => { setPin(e.target.value); setHint(null); }}
          />
        </div>
        <Button type="submit">{t("home.pin.find")}</Button>
      </form>
      {hint && <p id={`${id}-hint`} role="alert" className="m-0 mt-2 text-sm font-semibold">{t(hint === "six-digits" ? "home.pin.sixDigits" : "home.pin.firstDigit")}</p>}
      <div role="status" className={result ? "mt-4" : undefined}>
        {result?.kind === "loading" && <p className="m-0 text-ink-muted">{t("home.pin.loading")}</p>}
        {result?.kind === "error" && <p className="m-0">{t("home.pin.error")}</p>}
        {result?.kind === "none" && (
          <p className="m-0">{t("home.pin.none")} <Link href="/representatives" className={`font-semibold text-accent underline underline-offset-4 ${focusRing}`}>{t("home.pin.other")}</Link></p>
        )}
        {result?.kind === "mps" && (<>
          {result.mps.length > 1 && <p className="m-0 text-ink-muted">{t("home.pin.several")}</p>}
          <ul className="m-0 list-none p-0">
            {result.mps.map((mp) => (
              <li key={mp.id} className="border-t border-line py-2 first:border-0">
                <p className="m-0 font-semibold">{mp.name}</p>
                <p className="m-0 text-sm text-ink-muted">{t("home.pin.seat", { constituency: mp.constituency, state: mp.state, party: mp.party })}</p>
              </li>
            ))}
          </ul>
        </>)}
      </div>
    </section>
  );
}
