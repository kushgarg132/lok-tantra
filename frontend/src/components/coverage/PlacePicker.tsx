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

const NONE: { districts: Place[]; pcs: Place[]; acs: Place[] } = { districts: [], pcs: [], acs: [] };

/** "Kalol (no. 38)": two seats of one State can share a name (Story 10.2). */
const seatName = (a: Place) => t("me.assemblySeat", { name: a.name, no: a.code.slice(a.code.lastIndexOf("-") + 1) });

/** UX-DR32: State, then District (Story 11.6, once the State has any on record), Lok Sabha or Assembly constituency. */
export function PlacePicker({ states }: { states: Place[] }) {
  const router = useRouter();
  const ids = { state: useId(), status: useId() };
  const [state, setState] = useState("");
  const [seats, setSeats] = useState(NONE);
  const [status, setStatus] = useState<"idle" | "loading" | "loaded" | "error" | "gone">("idle");
  const latest = useRef("");

  async function pickState(code: string) {
    latest.current = code;
    setState(code); setSeats(NONE);
    if (!code) return setStatus("idle");
    setStatus("loading");
    try {
      const view = await apiFetch<JurisdictionView>(`/api/views/jurisdiction/${code}`);
      if (latest.current !== code) return; // a later choice won
      setSeats({ districts: view.children.filter((c) => c.kind === "DISTRICT"), pcs: view.children.filter((c) => c.kind === "PC"), acs: view.children.filter((c) => c.kind === "AC").map((c) => ({ ...c, name: seatName(c) })) });
      setStatus("loaded");
    } catch (err) {
      if (latest.current === code) setStatus(err instanceof ApiError && err.status === 404 ? "gone" : "error");
    }
  }

  const chosen = states.find((s) => s.code === state);
  const open = (code: string) => router.push(`/place/${code}`);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.state} className={cn(labelCaps, "text-ink-muted")}>{t("me.state")}</label>
        <select id={ids.state} className={select} value={state} onChange={(e) => pickState(e.target.value)} aria-describedby={ids.status}>
          <option value="">{t("me.choose")}</option>
          {states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
        {/* Announces loading, the counts, an empty State or a failure; a failed load can be retried. */}
        <p id={ids.status} role="status" aria-live="polite" className="m-0 text-sm">
          {status === "loading" ? t("me.loading") : status === "loaded" ? (seats.pcs.length || seats.acs.length ? t(seats.districts.length ? "me.loadedDistricts" : "me.loaded", { d: seats.districts.length, pc: seats.pcs.length, ac: seats.acs.length }) : t("me.none"))
            : status === "gone" ? t("me.stateGone") : status === "error" ? t("me.loadFailed") : ""}
        </p>
        {status === "error" && <Button onClick={() => pickState(state)} className="self-start">{t("me.retry")}</Button>}
      </div>
      {/* key: another State starts both choices again. */}
      {seats.districts.length > 0 && <SeatChoice key={`d-${state}`} label={t("me.district")} action={t("me.showDistrict")} seats={seats.districts} loading={false} onOpen={open} />}
      <SeatChoice key={`pc-${state}`} label={t("me.constituency")} action={t("me.show")} seats={seats.pcs} loading={status === "loading"} onOpen={open} />
      <SeatChoice key={`ac-${state}`} label={t("me.assembly")} action={t("me.showMla")} seats={seats.acs} loading={status === "loading"} onOpen={open} />
      {chosen && <p className="m-0"><Link prefetch={false} href={`/place/${chosen.code}`} className={`text-accent underline underline-offset-4 ${focusRing}`}>{t("me.wholeState", { name: chosen.name })}</Link></p>}
    </div>
  );
}

function SeatChoice({ label, action, seats, loading, onOpen }: { label: string; action: string; seats: Place[]; loading: boolean; onOpen: (code: string) => void }) {
  const id = useId();
  const [code, setCode] = useState("");
  const submit = (e: FormEvent) => { e.preventDefault(); if (code) onOpen(code); };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        <label htmlFor={id} className={cn(labelCaps, "text-ink-muted")}>{label}</label>
        <select id={id} className={select} value={code} onChange={(e) => setCode(e.target.value)} disabled={!seats.length}>
          <option value="">{loading ? t("me.loading") : t("me.choose")}</option>
          {seats.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </div>
      <Button type="submit" disabled={!code}>{action}</Button>
    </form>
  );
}
