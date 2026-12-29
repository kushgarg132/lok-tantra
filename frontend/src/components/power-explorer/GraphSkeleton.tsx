"use client";

import { useTheme } from "@/components/providers/ThemeProvider";
import { CANVAS_BG, canvasTheme } from "./graph-model";

/** Cold-open placeholder (UX-DR12): shimmer cards in a PM-centred tree while the graph loads. */
export function GraphSkeleton() {
  const theme = canvasTheme(useTheme().resolvedTheme);
  const rows = [1, 3, 4];
  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden items-center justify-center gap-10 p-4 md:p-8"
      style={{ backgroundColor: CANVAS_BG[theme] }}
      aria-busy="true"
    >
      <span className="sr-only">Loading the power graph</span>
      {rows.map((count, row) => (
        <div key={row} className="flex gap-4" aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className={`h-16 w-28 animate-pulse rounded-2xl md:h-20 md:w-40 ${theme === "dark" ? "bg-navy-700" : "bg-slate-200"}`} />
          ))}
        </div>
      ))}
    </div>
  );
}
