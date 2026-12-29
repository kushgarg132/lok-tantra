// Pure logic of the shared Sheet (Story 1.6): snap points and the stack. Rendering is in Sheet.tsx.

export type Snap = "peek" | "half" | "full";
/** Width of the right-docked sheet at `md` (Sheet.tsx `md:w-[400px]`); the graph keeps the focus clear of it (Story 4.3). */
export const SIDE_PANEL_W = 400;
const ORDER: Snap[] = ["peek", "half", "full"];

/** DESIGN.md {spacing.sheet-snap-points}; Story 2.1 AC 1. */
export const SNAP_HEIGHT: Record<Snap, string> = { peek: "120px", half: "50vh", full: "92vh" };

/** One snap step; stepping down from peek closes the sheet. */
export function nextSnap(current: Snap, direction: "up" | "down"): Snap | "closed" {
  const i = ORDER.indexOf(current) + (direction === "up" ? 1 : -1);
  if (i < 0) return "closed";
  return ORDER[Math.min(i, ORDER.length - 1)];
}

const DRAG_PX = 60;
const FLICK_PX_S = 500;

/** Where a vertical drag on the sheet's handle lands: one step if it went far enough or was a flick. */
export function snapAfterDrag(current: Snap, offsetY: number, velocityY: number): Snap | "closed" {
  if (offsetY > DRAG_PX || velocityY > FLICK_PX_S) return nextSnap(current, "down");
  if (offsetY < -DRAG_PX || velocityY < -FLICK_PX_S) return nextSnap(current, "up");
  return current;
}

const MAX_DEPTH = 2; // EXPERIENCE.md: one level of stacking max

/** Open a sheet on top. A third sheet replaces the top one, which the caller must close. */
export function pushSheet(stack: string[], id: string): { stack: string[]; replaced: string | null } {
  if (stack.includes(id)) return { stack, replaced: null };
  if (stack.length < MAX_DEPTH) return { stack: [...stack, id], replaced: null };
  return { stack: [...stack.slice(0, MAX_DEPTH - 1), id], replaced: stack[stack.length - 1] };
}

export const popSheet = (stack: string[], id: string) => stack.filter((s) => s !== id);
