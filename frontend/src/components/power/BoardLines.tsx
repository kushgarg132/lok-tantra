"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { OfficeId } from "@/data/office-cards";
import type { BoardLink } from "@/lib/power/power-model";

type Box = { x: number; y: number; w: number; h: number };

/** From the edge of `a` to the edge of `b`: straight down to the next card, round the side of the column, or across. */
export function linePath(a: Box, b: Box): string {
  if (Math.abs(a.x - b.x) < 9) {
    const down = b.y > a.y;
    const gap = down ? b.y - (a.y + a.h) : a.y - (b.y + b.h);
    if (gap < a.h) { const x = a.x + a.w * 0.8; return `M${x} ${down ? a.y + a.h : a.y}V${down ? b.y : b.y + b.h}`; }
    const [y1, y2] = [a.y + a.h / 2, b.y + b.h / 2];
    return `M${a.x} ${y1}C${a.x - 22} ${y1} ${a.x - 22} ${y2} ${b.x} ${y2}`;
  }
  const right = b.x > a.x;
  const [x1, x2] = right ? [a.x + a.w, b.x] : [a.x, b.x + b.w];
  const [y1, y2, k] = [a.y + a.h / 2, b.y + b.h / 2, (x2 - x1) / 2];
  return `M${x1} ${y1}C${x1 + k} ${y1} ${x2 - k} ${y2} ${x2} ${y2}`;
}

/** The lines behind the cards, from 1024 px. The labels on the cards say the same, so this is hidden from screen readers. */
export function BoardLines({ board, selected, links }: { board: RefObject<HTMLDivElement | null>; selected: OfficeId | null; links: BoardLink[] }) {
  const [paths, setPaths] = useState<{ id: OfficeId; d: string; out: boolean }[]>([]);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = board.current;
    if (!el || !selected) return setPaths([]);
    // Offsets, not getBoundingClientRect: a card that is still lifting would be measured halfway.
    const box = (id: OfficeId): Box | null => {
      const c = el.querySelector<HTMLElement>(`[data-office="${id}"]`);
      return c && { x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight };
    };
    const draw = () => {
      const from = box(selected);
      setPaths(!from || getComputedStyle(svg.current!).display === "none" ? [] : links.flatMap((l) => {
        const to = box(l.other);
        return to ? [{ id: l.other, d: linePath(from, to), out: l.direction === "out" }] : [];
      }));
    };
    const ro = new ResizeObserver(draw); // also draws once at the start
    ro.observe(el);
    return () => ro.disconnect();
  }, [board, selected, links]);
  return (
    <svg ref={svg} aria-hidden className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible lg:block">
      {paths.map((p) => <path key={p.id} d={p.d} fill="none" strokeWidth={2.5} strokeLinecap="round" className={p.out ? "stroke-accent" : "stroke-signal"} />)}
    </svg>
  );
}
