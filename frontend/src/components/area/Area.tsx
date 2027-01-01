import Link from "next/link";
import type { AreaView } from "@/types/views/area";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { focusRing } from "@/components/ui/focus";
import { t, type MessageKey } from "@/lib/i18n";
import { AreaCards } from "./AreaCards";
import { AreaFinder } from "./AreaFinder";

export type AreaSearch = Record<string, string | string[] | undefined>;
const CODE = /^[A-Z0-9-]{2,32}$/;

/** The question in the address: one of pin, pc, state and q, or a PIN code and the constituency picked from its choices. `query` is what the backend is asked, empty for a question it would refuse. */
export function parseArea(search: AreaSearch): { asked: { pin?: string; pc?: string; state?: string; q?: string }; query: string; bad: MessageKey | null } {
  const value = (k: string) => [search[k]].flat()[0]?.trim() ?? "";
  const pin = value("pin").replace(/[\s-]/g, ""), pc = value("pc"), state = value("state"), q = value("q").slice(0, 100);
  if (/^[1-9]\d{5}$/.test(pin) && CODE.test(pc)) return { asked: { pin, pc }, query: `?pin=${pin}&pc=${pc}`, bad: null };
  if (pin) return /^[1-9]\d{5}$/.test(pin) ? { asked: { pin }, query: `?pin=${pin}`, bad: null } : { asked: { pin: value("pin").slice(0, 10) }, query: "", bad: "area.pinBad" };
  if (CODE.test(pc)) return { asked: { pc }, query: `?pc=${pc}`, bad: null };
  if (CODE.test(state)) return { asked: { state }, query: `?state=${state}`, bad: null };
  if (q) return { asked: { q }, query: `?q=${encodeURIComponent(q)}`, bad: null };
  return { asked: {}, query: "", bad: null };
}

/** Your area: a constituency by PIN code, State or name, and who represents it. Drawn by /representatives and, after launch, by /me. */
export async function Area({ action, search }: { action: string; search: AreaSearch }) {
  const { asked, query, bad } = parseArea(search);
  const view = await apiGetSoon<AreaView>(`/api/views/area${query}`, { revalidate: FACT_REVALIDATE });
  const place = view?.place, choices = view?.choices ?? [];
  const message = bad && view ? null : !view ? t("area.failed") : !query ? null : place ? null
    : choices.length ? t(view.partial ? "area.partial" : asked.pin ? "area.several" : "area.pick", { n: choices.length })
    : asked.pin ? t("area.nonePin", { pin: asked.pin }) : asked.q ? t("area.noneName", { query: asked.q }) : t("area.noneCode");
  return (
    <>
      <h1 className="m-0 max-w-[18ch] text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("area.title")}</h1>
      <p className="m-0 mt-3 max-w-[55ch] text-lg">{t("area.lead")}</p>
      <AreaFinder action={action} asked={asked} bad={bad && t(bad)} />
      <section aria-label={t("area.result")} className="mt-10">
        <div role="status">
          {place && <h2 className="m-0 font-display text-2xl font-medium tracking-[-0.02em] md:text-3xl">{place.name}{place.state !== place.name && <span className="text-ink-muted">, {place.state}</span>}</h2>}
          {message && <p className="m-0 text-lg">{message}</p>}
        </div>
        {place && <AreaCards cards={view.cards} />}
        {choices.length > 0 && (
          <ul className="surface-solid m-0 mt-4 grid list-none gap-x-8 rounded-card px-4 py-2 sm:grid-cols-2 lg:grid-cols-3">
            {choices.map((c) => (
              <li key={c.code}>
                <Link prefetch={false} href={`${action}?${asked.pin ? `pin=${asked.pin}&` : ""}pc=${c.code}`} className={`group block min-h-11 rounded-xl py-3 text-ink no-underline ${focusRing}`}>
                  <span className="block font-semibold leading-5 group-hover:underline">{c.name}</span>
                  <span className="mt-0.5 block text-sm leading-5 text-ink-muted">{[!asked.state && c.state, c.mp ?? (c.vacant && t("area.vacant"))].filter(Boolean).join(" · ") || t("area.unknown")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!place && !choices.length && view && (
          <>
            <h2 className={`m-0 font-display text-xl font-medium tracking-[-0.01em] ${message ? "mt-8" : ""}`}>{t("area.pickState")}</h2>
            <ul className="surface-solid m-0 mt-4 grid list-none gap-x-8 rounded-card px-4 py-2 sm:grid-cols-2 lg:grid-cols-3">
              {view.states.map((x) => <li key={x.code}><Link prefetch={false} href={`${action}?state=${x.code}`} className={`flex min-h-11 items-center text-ink underline-offset-4 hover:underline ${focusRing}`}>{x.name}</Link></li>)}
            </ul>
          </>
        )}
        {place && asked.pc === undefined && asked.pin && <p className="m-0 mt-4 max-w-[65ch] text-sm text-ink-muted">{t("area.pinNote")}</p>}
      </section>
    </>
  );
}
