import { buttonVariants } from "@/components/ui/Button";
import { focusRing, motionColors } from "@/components/ui/focus";

// The look of the admin screens: solid, dense, one accent. The signal colour marks a refusal or something that needs a look; its words always say what.
export const panel = "surface-solid min-w-0 rounded-card p-4";
export const scroll = "overflow-x-auto"; // a wide table scrolls in its own box, never the page
export const label = "mb-1 block text-sm font-semibold text-ink-muted";
export const field = `min-h-11 rounded-card border border-line bg-surface px-3 text-base text-ink placeholder:text-ink-muted ${motionColors} ${focusRing}`;
export const input = `${field} w-full`;
export const btn = buttonVariants({ variant: "secondary", className: "justify-self-start px-4" });
export const primary = buttonVariants({ variant: "primary", className: "justify-self-start px-4" });
/** Refuses, deletes or hides something. */
export const danger = buttonVariants({ variant: "secondary", className: "justify-self-start border-signal px-4 text-signal" });
export const link = `text-accent underline underline-offset-4 ${focusRing}`;
export const error = "m-0 text-sm font-semibold text-signal";
export const badge = "inline-flex items-center rounded-chip border border-line px-2 text-sm text-ink";
export const badgeWarn = "inline-flex items-center rounded-chip border border-signal px-2 text-sm font-semibold text-signal";
export const h2 = "m-0 font-display text-2xl font-medium tracking-[-0.01em] text-ink";
