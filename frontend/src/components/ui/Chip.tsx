import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { labelCaps } from "./focus";

interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  /** Any CSS colour, e.g. `var(--color-party-1)`; draws a leading dot. */
  dot?: string;
}

/** Static label. For a tappable chip, wrap it in a Button or link. */
export function Chip({ dot, className, children, ...rest }: ChipProps) {
  return (
    <span className={cn(`inline-flex items-center gap-1.5 rounded-chip border border-line-soft bg-chip px-2.5 py-0.5 text-ink ${labelCaps}`, className)} {...rest}>
      {dot && <span aria-hidden className="size-2 rounded-full" style={{ background: dot }} />}
      {children}
    </span>
  );
}
