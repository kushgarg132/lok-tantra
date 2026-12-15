"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, apiFetch } from "@/lib/api/client";
import { t, type MessageKey } from "@/lib/i18n";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import type { OfficeProfile, PersonProfile } from "@/types/power-explorer";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Skeleton } from "@/components/ui/Skeleton";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { EntityAvatar } from "@/components/media/EntityAvatar";
import { referenceList } from "./citation-model";
import { basisLabel, careerDate, careerNote, headerFrom, primaryBasis, mechanismLabel, nodeFor, profileProvenance, sectionsFor, type ProfileHeader, type SectionId } from "./profile-model";

type Absence = "not-established" | "discontinued";
type Load = { status: "loading" } | { status: "error"; notFound: boolean; reason?: Absence } | { status: "ok"; data: OfficeProfile | PersonProfile };

const NOT_FOUND: Record<Absence, MessageKey> = { "not-established": "profile.notEstablished", discontinued: "profile.discontinued" };
/** The 404 body's reason (an Office that exists, but not on the date). */
const absenceOf = (body: unknown): Absence | undefined => {
  const r = (body as { reason?: unknown } | null)?.reason;
  return r === "not-established" || r === "discontinued" ? r : undefined;
};

const SECTION_TITLE: Record<SectionId, MessageKey> = {
  career: "profile.section.career",
  powers: "profile.section.powers",
  accountability: "profile.section.accountability",
};

const row = "border-b border-line-soft py-2 text-sm text-ink last:border-b-0";
const muted = "text-sm text-ink-muted";
/** Stored JSON (assets, cases) shown as plain text, never as HTML. */
const asText = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : JSON.stringify(v, null, 1));

function Glyph({ header }: { header: ProfileHeader }) {
  if (header.glyph === "person") {
    return <EntityAvatar name={header.title} photoUrl={header.photoUrl} color="var(--color-accent)" size="lg" className="rounded-card!" />;
  }
  return (
    <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-card border border-line text-ink">
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.5">
        {header.glyph === "institution"
          ? <path d="M3 9.5 12 4l9 5.5M5 10v8m4.5-8v8m5-8v8M19 10v8M3 20h18" />
          : <><circle cx="12" cy="12" r="8" /><path d="m12 7.5 1.3 3 3.2.2-2.5 2 .8 3.1-2.8-1.7-2.8 1.7.8-3.1-2.5-2 3.2-.2z" /></>}
      </svg>
    </span>
  );
}

function Section({ id, load, onRetry, children }: { id: SectionId; load: Load; onRetry: () => void; children: () => ReactNode }) {
  const title = t(SECTION_TITLE[id]);
  return (
    <section aria-labelledby={`profile-${id}`} className="space-y-2">
      <h3 id={`profile-${id}`} className={`border-b border-line pb-1 text-ink-muted ${labelCaps}`}>{title}</h3>
      {load.status === "loading" && <Skeleton lines={3} height="0.875rem" />}
      {load.status === "error" && load.notFound && (
        <p className="text-sm text-ink">{t(load.reason ? NOT_FOUND[load.reason] : "profile.notFound")}</p>
      )}
      {load.status === "error" && !load.notFound && (
        <div className="flex items-center gap-3">
          <p className="text-sm text-ink">{t("profile.loadError", { section: title })}</p>
          <Button variant="secondary" onClick={onRetry}>{t("error.retry")}</Button>
        </div>
      )}
      {load.status === "ok" && children()}
    </section>
  );
}

/** Profile sheet (Story 2.1): header from the route once loaded (the graph node until then), sections from the route. Plain bodies; 2.2–2.4 enrich them. */
export function ProfileSheet() {
  const { profile, closeProfile, openProfile, openCitation, focusOffice, nodes, activeDate, loadedDate } = usePowerExplorerStore();
  // The date the canvas is drawn for (Decision 3): a load in flight or failed never moves the sheet off it.
  const date = loadedDate ?? activeDate;
  // Tagged with the profile it belongs to, so a switched profile never shows the previous one's data.
  const [loaded, setLoaded] = useState<{ key: string; load: Load } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [taps, setTaps] = useState(0); // career taps below md: each one remounts the sheet at peek, even when already there
  const lastTap = useRef(0); // only the latest career tap may move focus to the canvas
  const profileKey = profile ? `${profile.kind}:${profile.id}:${date}` : "";

  // Keyed on kind and id, not the ref object: a career tap re-opens the same profile and must not refetch it.
  const kind0 = profile?.kind, id0 = profile?.id;
  useEffect(() => {
    if (!kind0 || !id0) return;
    let live = true; // a newer profile, date or retry drops this answer
    const key = `${kind0}:${id0}:${date}`;
    setLoaded({ key, load: { status: "loading" } });
    apiFetch<{ data: OfficeProfile | PersonProfile }>(`/api/graph/${kind0}/${encodeURIComponent(id0)}?date=${date}`)
      .then(({ data }) => { if (live) setLoaded({ key, load: { status: "ok", data } }); })
      .catch((err) => {
        console.error("[profile-sheet]", err);
        const notFound = err instanceof ApiError && err.status === 404;
        if (live) setLoaded({ key, load: { status: "error", notFound, reason: notFound ? absenceOf(err.body) : undefined } });
      });
    return () => { live = false; };
  }, [kind0, id0, date, attempt]);

  if (!profile) return null;
  const load: Load = loaded?.key === profileKey ? loaded.load : { status: "loading" };
  const data = load.status === "ok" ? load.data : null;
  const node = nodeFor(profile, nodes);
  const fromNode = node ? headerFrom(node, profile.kind) : null;
  // Route data wins once loaded (the node can be collapsed away); never an empty title.
  const base: ProfileHeader = data && "name" in data ? { title: data.name, glyph: "person", photoUrl: data.photoUrl, holder: null }
    : data ? { title: data.title, glyph: data.kind, photoUrl: null, holder: data.holder && { personId: data.holder.personId, name: data.holder.name } }
    : fromNode ?? { title: "", glyph: profile.kind, photoUrl: null, holder: null };
  const header: ProfileHeader = { ...base, title: base.title || fromNode?.title || t("profile.untitled") };
  const kind = profile.kind === "person" ? "person" : (data && "kind" in data ? data.kind : (node?.type ?? "office"));
  const provenance = profileProvenance(data?.source ?? null, date);
  const retry = () => setAttempt((n) => n + 1);
  // Career tap (AC 4): minimize to peek, reload at the Tenure's start, focus the Office, then land on the graph.
  const showOffice = async (start: string, positionId: string, title: string) => {
    const surface = () => document.querySelector<HTMLElement>("[data-sheet-return]");
    const tap = ++lastTap.current;
    // Peek exists below md only; the md+ side panel stays as is (no remount, Decision 4).
    const narrow = !window.matchMedia("(min-width: 768px)").matches;
    if (narrow) setTaps((n) => n + 1);
    openProfile({ kind: profile.kind, id: profile.id, snap: narrow ? "peek" : profile.snap, opener: surface() });
    await focusOffice(start, positionId, title);
    const open = usePowerExplorerStore.getState().profile;
    // A slow load: land on the graph only if the user has not moved on (another tap, another or no profile).
    if (tap === lastTap.current && open?.kind === profile.kind && open.id === profile.id) surface()?.focus({ preventScroll: true });
  };
  const person = data && "tenures" in data ? data : null;
  const offices = person ? person.currentOffices : data ? [data as OfficeProfile] : [];

  const bodies: Record<SectionId, () => ReactNode> = {
    career: () => {
      if (!person || person.tenures.length === 0) return <p className={muted}>{t("profile.noTenures")}</p>;
      const note = careerNote(person.tenures, date);
      // Plain list, equal weight per step: no arrows, connectors or ladder (AC 5).
      return (
        <div>
          <ol>
            {person.tenures.map((x, i) => {
              const at = careerDate(x);
              return (
              <li key={i} className={row}>
                <button
                  type="button"
                  aria-label={x.startDateApproximate
                    ? t("profile.career.focusApprox", { office: x.positionTitle, date: at, year: x.startDate.slice(0, 4) })
                    : t("profile.career.focus", { office: x.positionTitle, date: at })}
                  onClick={() => void showOffice(at, x.positionId, x.positionTitle)}
                  className={`-mx-1 inline-flex min-h-11 cursor-pointer items-center rounded-card px-1 text-left font-semibold text-accent underline underline-offset-2 ${focusRing}`}
                >
                  {x.positionTitle}
                </button>
                <span className="block">
                  {x.startDateApproximate && <span aria-hidden>≈ </span>}
                  {x.startDate} – {x.endDate ?? t("profile.present")} · {mechanismLabel(x.mechanism)}
                </span>
                {/* Visible, not hover-only: touch has no hover (AC 3). */}
                {x.startDateApproximate && <span className={`block ${muted}`}>{t("profile.career.approx")}</span>}
                <span className={`block ${muted}`}>{x.institutionName}</span>
                <span className={`block font-body text-ink-muted ${labelCaps}`}>{t("profile.career.source")}</span>
              </li>
              );
            })}
          </ol>
          {note && <p className={`pt-2 ${muted}`}>{note}</p>}
        </div>
      );
    },
    powers: () => {
      if (offices.length === 0) return <p className={muted}>{t("profile.noOffice", { date })}</p>;
      return (
        <div className="space-y-5">
          {offices.map((office, i) => {
            const primary = primaryBasis(office);
            return (
            <div key={`${i}-${office.id}`} className="space-y-2">
              {person && <p className="text-sm font-semibold text-ink">{office.title}</p>}
              {primary && <p className={muted}>{primary}</p>}
              {office.powers.length > 0 ? (
                <ul>
                  {office.powers.map((p, j) => (
                    <li key={j} className={row}>
                      <span className="block">{p.text}</span>
                      {p.articles.length > 0 ? (
                        <span className="flex flex-wrap gap-x-1">
                          {p.articles.map((a) => (
                            <button
                              key={a}
                              type="button"
                              aria-label={t("profile.citationOf", { name: p.text, refs: referenceList([a], office.constitutionalBasisText) })}
                              onClick={(ev) => openCitation({
                                articles: p.articles, text: office.constitutionalBasisText,
                                label: t("profile.powerCitation", { office: office.title, power: p.text }), from: "office", opener: ev.currentTarget,
                              })}
                              className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center rounded-chip ${focusRing}`}
                            >
                              <Chip className="text-accent">{t("profile.article", { a })}</Chip>
                            </button>
                          ))}
                        </span>
                      ) : (
                        <span className={`block ${muted}`}>{basisLabel(p.basis)} · {t("profile.powerSource", { source: p.source ?? "" })}</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className={muted}>{t("profile.noPowers")}</p>}
              {office.appointedBy && <p className="text-sm text-ink"><span className={muted}>{t("profile.appointedBy")}:</span> {office.appointedBy}</p>}
              {office.removableBy && <p className="text-sm text-ink"><span className={muted}>{t("profile.removableBy")}:</span> {office.removableBy}</p>}
            </div>
            );
          })}
        </div>
      );
    },
    accountability: () => {
      if (!person) return null;
      const a = person.accountability;
      const missing = <p className={muted}>{t("profile.notAvailable", { source: a.source })}</p>;
      const group = (label: MessageKey, body: ReactNode) => (
        <div className="py-1">
          <h4 className="text-sm font-semibold text-ink">{t(label)}</h4>
          {body}
        </div>
      );
      return (
        <div>
          {group("profile.assets", a.assets != null ? <p className="whitespace-pre-wrap text-sm text-ink">{asText(a.assets)}</p> : missing)}
          {group("profile.criminalCases", a.criminalCases != null ? <p className="whitespace-pre-wrap text-sm text-ink">{asText(a.criminalCases)}</p> : missing)}
          {group("profile.elections", a.elections.length > 0 ? (
            <ul>{a.elections.map((e, i) => <li key={`${i}-${e.year}-${e.constituency}`} className={row}>{e.year}, {e.constituency}: {t(e.result === "won" ? "profile.won" : "profile.lost")}</li>)}</ul>
          ) : <p className={muted}>{t("profile.notAvailable", { source: a.electionsSource })}</p>)}
          {a.updatedAt && <p className={`pt-1 ${muted}`}>{t("profile.updated", { date: a.updatedAt })}</p>}
        </div>
      );
    },
  };

  return (
    <Sheet
      key={`${profile.kind}:${profile.id}:${profile.snap ? `${profile.snap}:${taps}` : ""}`} // each profile opens fresh (top of the body, focus on ×); a career tap remounts it at peek
      open
      returnFocus={profile.opener}
      onClose={closeProfile}
      label={t("profile.label", { name: header.title })}
      initialSnap={profile.snap ?? "half"}
      footer={
        <div className="space-y-1">
          {/* Time-travel scrubber placeholder (AC 10); the working one is Epic 3. */}
          <div aria-hidden className="flex items-center gap-3">
            <span className={`text-ink-muted ${labelCaps}`}>{t("profile.scrubber")}</span>
            <span className="relative h-px flex-1 bg-line">
              <span className="absolute right-0 top-1/2 size-2 -translate-y-1/2 rounded-card bg-accent" />
            </span>
            <span className={`font-body text-ink ${labelCaps}`}>{date}</span>
          </div>
          <p className="font-body text-xs text-ink-muted">{provenance}</p>
        </div>
      }
    >
      <div className="flex flex-col gap-5 pt-1 font-body">
        <header className="flex items-start gap-3 pr-10">
          <Glyph header={header} />
          <div className="min-w-0 space-y-1">
            <h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.01em] text-ink">{header.title}</h2>
            <p className="text-xs text-ink-muted">{provenance}</p>
          </div>
        </header>
        {header.holder && (
          <Button
            variant="secondary"
            // This button unmounts with the old sheet: focus returns to the canvas on close.
            onClick={() => openProfile({ kind: "person", id: header.holder!.personId, opener: document.querySelector<HTMLElement>("[data-sheet-return]") })}
            className="w-full justify-start font-body text-sm normal-case tracking-normal"
          >
            {t("profile.heldBy", { name: header.holder.name })}
          </Button>
        )}
        {sectionsFor(kind).map((id) => <Section key={id} id={id} load={load} onRetry={retry}>{bodies[id]}</Section>)}
      </div>
    </Sheet>
  );
}
