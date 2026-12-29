import type { OfficeCard } from "@/data/office-cards";
import { longDate, type BoardLink, type Holder } from "@/lib/power/power-model";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Who holds the office, as one line. `null`: the holders were not loaded. */
export function holderText(card: OfficeCard, holder: Holder | null): string {
  if (!holder) return t("power.notLoaded");
  if (holder.kind === "no-record") return t("power.noRecord");
  if (holder.kind === "vacant") return t("power.vacant", { date: longDate(holder.since) });
  if (holder.kind === "not-yet") return t("power.notYet", { date: longDate(holder.from) });
  const { name } = holder.term;
  if (!card.holderRole) return name;
  return card.holderRole === "Led by" ? t("power.ledBy", { name }) : t("power.withRole", { name, role: card.holderRole });
}

interface Props { card: OfficeCard; holder: Holder | null; selected: boolean; link: BoardLink | undefined; dim: boolean; onSelect: (el: HTMLButtonElement) => void }

/** The height does not depend on the holder, so no card moves when the date does. */
export function OfficeCardButton({ card, holder, selected, link, dim, onSelect }: Props) {
  return (
    <button
      type="button"
      data-office={card.id}
      data-dim={dim ? "" : undefined}
      aria-pressed={selected}
      onClick={(e) => onSelect(e.currentTarget)}
      className={cn(
        "surface-solid relative flex h-full w-full scroll-mt-24 cursor-pointer flex-col rounded-card px-4 pb-4 pt-3 text-start",
        "transition-transform duration-(--dur-move) ease-(--ease-standard) hover:-translate-y-0.5", focusRing,
        selected && "-translate-y-1 outline-solid outline-[3px] outline-accent hover:-translate-y-1",
        dim && "scale-[.97] shadow-none",
      )}
    >
      <span className={cn("block font-semibold leading-5 transition-opacity duration-(--dur-fast)", dim && "opacity-70")}>{card.name}</span>
      <span className={cn("mt-1 line-clamp-2 block h-10 text-sm leading-5 text-ink-muted transition-opacity duration-(--dur-fast)", dim && "opacity-80")}>{holderText(card, holder)}</span>
      {link && (
        <span className={cn("absolute -bottom-3 start-3 z-10 rounded-full px-2.5 py-1.5 text-[13px] font-semibold leading-none text-accent-ink", link.direction === "out" ? "bg-accent" : "bg-signal")}>
          {link.labels.join(", ")}
        </span>
      )}
    </button>
  );
}
