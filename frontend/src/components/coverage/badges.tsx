import { copy } from "@shared/copy";
import type { PositionLayer } from "@/types/provenance";
import { Chip } from "@/components/ui/Chip";

/** District data is beta (CV-PRD 6.3); every other Layer shows nothing. */
export function BetaBadge({ layer }: { layer: PositionLayer }) {
  return layer === "DISTRICT" ? <Chip>{copy.beta}</Chip> : null;
}

/** `stale` comes from freshness() in the backend; the page never works out dates itself. */
export function StaleFlag({ stale }: { stale: boolean }) {
  return stale ? <Chip className="border-accent">{copy.mayBeOutdated}</Chip> : null;
}
