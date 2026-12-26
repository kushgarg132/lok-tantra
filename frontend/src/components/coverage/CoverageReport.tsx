import type { PositionLayer, PositionTier } from "@/types/provenance";
import type { AccuracyResult, CoverageFigures, CoverageView } from "@/types/views/coverage";
import { labelCaps } from "@/components/ui/focus";
import { t, type MessageKey } from "@/lib/i18n";
import { formatDate } from "./format";

// Story 13.1 (CV-FR-17, UX-DR33): every Layer and Tier gets the same card, whether it has Offices or not, so District
// and Tier B are as visible as Parliament. Local Body is always "not covered" until Epic 11 adds its feeds.

const LAYERS: PositionLayer[] = ["UNION", "PARLIAMENT", "STATE", "DISTRICT", "LOCAL_BODY"];
const TIERS: PositionTier[] = ["A", "B"];
const layerName = (l: PositionLayer) => t(`coverage.layer.${l}` as MessageKey);
const TIME = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Rounded down to 0.1%: a share is never shown above what it is. */
export const share = (c: number | null) => (c === null ? "–" : `${Math.floor(c * 1000) / 10}%`);

function Figures({ f, layer, oldest }: { f?: CoverageFigures; layer: PositionLayer; oldest?: string | null }) {
  if (layer === "LOCAL_BODY") return <><p className="m-0 font-display text-2xl font-semibold">{t("coverage.notCovered")}</p><p className="m-0 text-sm text-ink-muted">{t("coverage.localBody")}</p></>;
  if (!f || !f.positions) return <p className="m-0 font-display text-2xl font-semibold">{t("coverage.none")}</p>;
  return (
    <>
      <p className="m-0 font-display text-2xl font-semibold">{share(f.coverage)}</p>
      <p className="m-0 text-sm">{t("coverage.ratio", { covered: f.covered, total: f.positions - f.vacant })}{f.vacant ? ` · ${t("coverage.vacant", { n: f.vacant })}` : ""}</p>
      {oldest && <p className="m-0 text-sm text-ink-muted">{t("coverage.oldest", { date: formatDate(oldest) })}</p>}
    </>
  );
}

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

/** Accuracy audit of one Layer (Story 13.2). No completed month: says so, with no figure. */
function Accuracy({ a, layer }: { a?: AccuracyResult; layer: PositionLayer }) {
  if (layer === "LOCAL_BODY" && !a) return <Figures layer={layer} />;
  if (!a) return <p className="m-0 font-display text-2xl font-semibold">{t("coverage.accuracyNone")}</p>;
  return (
    <>
      <p className="m-0 font-display text-2xl font-semibold">{a.interval ? share(a.correct / a.checked) : t("coverage.accuracyAllUnverified")}</p>
      {a.interval && (
        <>
          {/* Rounded outward: the interval is never shown narrower than it is. */}
          <p className="m-0 text-sm">{t("coverage.accuracyRange", { low: share(a.interval[0]), high: `${Math.ceil(a.interval[1] * 1000) / 10}%` })}</p>
          <p className="m-0 text-sm">{t("coverage.accuracyRatio", { correct: a.correct, checked: a.checked })}</p>
        </>
      )}
      {a.tierA.checked > 0 && <p className="m-0 text-sm">{t("coverage.accuracyTierA", a.tierA)}</p>}
      {a.unverified > 0 && <p className="m-0 text-sm">{t("coverage.accuracyUnverified", { n: a.unverified })}</p>}
      <p className="m-0 text-sm text-ink-muted">{t("coverage.accuracyMonth", { month: MONTH.format(new Date(`${a.month}-01`)) })}</p>
    </>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="rounded-lg border border-line p-4">
      <h3 className={`m-0 mb-2 text-ink-muted ${labelCaps}`}>{title}</h3>
      {children}
    </li>
  );
}

function Section({ id, heading, children }: { id: string; heading: MessageKey; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`coverage-${id}`} className="mt-8 border-t border-line pt-3">
      <h2 id={`coverage-${id}`} className={`m-0 mb-3 text-ink-muted ${labelCaps}`}>{t(heading)}</h2>
      {children}
    </section>
  );
}

const grid = "m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3";

export function CoverageReport({ view: v }: { view: CoverageView }) {
  const cell = "border-t border-line-soft px-2 py-2 text-left align-top";
  return (
    <article className="mx-auto max-w-5xl px-4 py-8 font-body text-ink md:py-12">
      <h1 className="m-0 font-display text-3xl font-semibold md:text-4xl">{t("coverage.title")}</h1>
      <p className="m-0 mt-2 max-w-3xl">{t("coverage.lead")}</p>
      <p className="m-0 mt-2 text-sm text-ink-muted">
        {v.generatedAt ? t("coverage.updated", { time: TIME.format(new Date(v.generatedAt)) }) : t("coverage.pending")}
      </p>
      <Section id="layers" heading="coverage.layers">
        <ul className={grid}>
          {LAYERS.map((l) => {
            const f = v.layers.find((x) => x.layer === l);
            return <Card key={l} title={layerName(l)}><Figures f={f} layer={l} oldest={f?.oldestLastChecked} /></Card>;
          })}
        </ul>
      </Section>
      <Section id="tiers" heading="coverage.tiers">
        <ul className={grid}>
          {LAYERS.flatMap((l) => TIERS.map((tier) => (
            <Card key={`${l}-${tier}`} title={`${layerName(l)} · ${t("coverage.tier", { tier })}`}>
              <Figures f={v.tiers.find((x) => x.layer === l && x.tier === tier)} layer={l} />
            </Card>
          )))}
        </ul>
      </Section>
      <Section id="accuracy" heading="coverage.accuracy">
        <p className="m-0 mb-3 max-w-3xl text-sm">{t("coverage.accuracyLead")}</p>
        <ul className={grid}>
          {/* `?? []`: a response cached or sent by a backend from before Story 13.2 has no `accuracy`. */}
          {LAYERS.map((l) => <Card key={l} title={layerName(l)}><Accuracy a={(v.accuracy ?? []).find((x) => x.layer === l)} layer={l} /></Card>)}
        </ul>
      </Section>
      <Section id="states" heading="coverage.states">
        {v.states.length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  {(["coverage.colPlace", "coverage.colLevel", "coverage.colCovered", "coverage.colShare"] as const).map((k) => <th key={k} scope="col" className={`${cell} border-t-0 ${labelCaps} text-ink-muted`}>{t(k)}</th>)}
                </tr>
              </thead>
              <tbody>
                {v.states.map((r) => (
                  <tr key={`${r.state?.code ?? r.state?.name ?? "IN"}-${r.layer}-${r.tier}`}>
                    <th scope="row" className={`${cell} font-normal`}>{r.state?.name ?? t("coverage.allIndia")}</th>
                    <td className={cell}>{layerName(r.layer)} · {t("coverage.tier", { tier: r.tier })}</td>
                    <td className={cell}>{t("coverage.ratio", { covered: r.covered, total: r.positions - r.vacant })}</td>
                    <td className={cell}>{share(r.coverage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="m-0 text-ink-muted">{t("coverage.none")}</p>}
      </Section>
    </article>
  );
}
