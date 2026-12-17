"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { JurisdictionView } from "@/types/views/jurisdiction";
import { Button } from "@/components/ui/Button";
import { focusRing, labelCaps, motionColors } from "@/components/ui/focus";
import { ApiError, apiFetch } from "@/lib/api/client";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Place = { code: string; name: string };
const select = `min-h-11 w-full rounded-card border border-line bg-surface px-3 font-body text-base text-ink ${motionColors} ${focusRing}`;

/** UX-DR32: State, then Lok Sabha constituency (Districts and the PIN helper come with Stories 11.6 and 12.10). */
export function PlacePicker({ states }: { states: Place[] }) {
  const router = useRouter();
  const ids = { state: useId(), pc: useId(), status: useId() };
  const [state, setState] = useState("");
  const [pcs, setPcs] = useState<Place[]>([]);
  const [pc, setPc] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "loaded" | "error" | "gone">("idle");
  const latest = useRef("");

  async function pickState(code: string) {
    latest.current = code;
    setState(code); setPc(""); setPcs([]);
    if (!code) return setStatus("idle");
    setStatus("loading");
    try {
      const view = await apiFetch<JurisdictionView>(`/api/views/jurisdiction/${code}`);
      if (latest.current !== code) return; // a later choice won
      setPcs(view.children.filter((c) => c.kind === "PC"));
      setStatus("loaded");
    } catch (err) {
      if (latest.current === code) setStatus(err instanceof ApiError && err.status === 404 ? "gone" : "error");
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pc) router.push(`/place/${pc}`);
  }

  const chosen = states.find((s) => s.code === state);
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.state} className={cn(labelCaps, "text-ink-muted")}>{t("me.state")}</label>
        <select id={ids.state} className={select} value={state} onChange={(e) => pickState(e.target.value)}>
          <option value="">{t("me.choose")}</option>
          {states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.pc} className={cn(labelCaps, "text-ink-muted")}>{t("me.constituency")}</label>
        <select id={ids.pc} className={select} value={pc} onChange={(e) => setPc(e.target.value)} disabled={!pcs.length} aria-describedby={ids.status}>
          <option value="">{status === "loading" ? t("me.loading") : t("me.choose")}</option>
          {pcs.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        {/* Announces loading, the count, an empty State or a failure; a failed load can be retried. */}
        <p id={ids.status} role="status" aria-live="polite" className="m-0 text-sm">
          {status === "loading" ? t("me.loading") : status === "loaded" ? (pcs.length ? t("me.loaded", { n: pcs.length }) : t("me.none"))
            : status === "gone" ? t("me.stateGone") : status === "error" ? t("me.loadFailed") : ""}
        </p>
        {status === "error" && <Button onClick={() => pickState(state)} className="self-start">{t("me.retry")}</Button>}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={!pc}>{t("me.show")}</Button>
        {chosen && <Link href={`/place/${chosen.code}`} className={`underline ${focusRing}`}>{t("me.wholeState", { name: chosen.name })}</Link>}
      </div>
    </form>
  );
}
