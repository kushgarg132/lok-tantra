import type { AreaCard } from "@/types/views/area";
import { coveragePublic } from "@shared/flags";
import { PersonPhoto } from "@/components/ui/PersonPhoto";
import { focusRing } from "@/components/ui/focus";
import { safeHref } from "@/components/coverage/format";
import { t } from "@/lib/i18n";
import { longDate } from "@/lib/power/power-model";

const link = `inline-flex min-h-11 items-center text-accent underline underline-offset-4 ${focusRing}`;
const STATUS = { vacant: "area.vacant", unknown: "area.unknown", unpublished: "area.unpublished", choose: "area.chooseMla" } as const;

function Card({ card }: { card: AreaCard }) {
  const source = card.sourceUrl && safeHref(card.sourceUrl);
  return (
    <article className="surface-solid flex h-full flex-col rounded-card p-4">
      <p className="m-0 text-sm leading-5 text-ink-muted sm:min-h-10">{card.title}</p>
      {card.role === "local" && <p className="m-0 mt-1 text-sm leading-5 text-ink-muted">{t("area.localNote")}</p>}
      {card.status === "held" ? (
        <div className="mt-3 flex flex-1 gap-4 sm:flex-col sm:gap-0">
          <PersonPhoto name={card.name ?? ""} photo={card.photo} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col items-start sm:mt-3">
            <h3 className="m-0 text-lg font-semibold leading-6">{card.name}</h3>
            {card.party && <p className="m-0 mt-0.5 leading-5">{card.party}</p>}
            {card.since && <p className="m-0 mt-1 text-sm text-ink-muted">{t("power.panel.since", { date: longDate(card.since) })}</p>}
            {source && <a href={source} className={`mt-auto text-sm ${link}`}>{t("power.panel.source")}</a>}
            {coveragePublic() && card.slug && <a href={`/p/${card.slug}`} className={link}>{t("hierarchy.profile")}</a>}
          </div>
        </div>
      ) : (
        <>
          <h3 className="m-0 mt-2 text-lg font-semibold leading-6 sm:mt-3">{t(STATUS[card.status])}</h3>
          {card.status === "unpublished" && <p className="m-0 mt-1 leading-6 text-ink-muted">{t("area.unpublishedWhy")}</p>}
          {card.status === "choose" && <a href="#assembly" className={link}>{t("area.chooseMlaLink")}</a>}
        </>
      )}
    </article>
  );
}

export function AreaCards({ cards }: { cards: AreaCard[] }) {
  return <ul className={`m-0 mt-5 grid list-none gap-4 p-0 sm:grid-cols-2 ${cards.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>{cards.map((c) => <li key={`${c.role} ${c.title}`}><Card card={c} /></li>)}</ul>;
}
