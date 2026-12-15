"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { SNAP_HEIGHT, snapAfterDrag, type Snap } from "./sheet-model";
import { useSheetStack } from "./sheet-stack";

export { SheetStack } from "./sheet-stack";

function useMdUp() {
  // Read at once (the sheet is client-only), so a desktop open never starts on the mobile path.
  const [md, setMd] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 768px)");
    const on = () => setMd(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return md;
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  initialSnap?: Snap;
  /** Drawn above the handle, e.g. the citation panel's chakra rule. */
  accent?: ReactNode;
  /** Pinned below the scrolling body at every snap point, e.g. provenance that must stay visible. */
  footer?: ReactNode;
  /** Where focus goes on close (the button that opened it); else the focused element at open, else `[data-sheet-return]`. */
  returnFocus?: HTMLElement | null;
  children: ReactNode;
}

/**
 * Shared sheet (Story 1.6, reused by Story 2.1): a bottom sheet with peek/half/full snap points below `md`, a right
 * side panel from `md`. Non-modal: no backdrop, scroll lock or focus trap, so the graph behind stays usable.
 * Escape and × close the top sheet; focus returns to whatever opened it.
 */
export function Sheet({ open, onClose, label, initialSnap = "half", accent, footer, returnFocus, children }: SheetProps) {
  const id = useId();
  const stackApi = useSheetStack();
  const md = useMdUp();
  const reduce = useReducedMotion();
  const [snap, setSnap] = useState<Snap>(initialSnap);
  // framer-motion keeps the first pan handler it gets: read the live snap through a ref.
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  const dragRef = useRef<{ y: number; t: number } | null>(null); // a swipe on the handle in progress
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    // Some browsers don't focus a clicked button: prefer the explicit opener, never <body>.
    const active = document.activeElement;
    openerRef.current = returnFocus ?? (active && active !== document.body ? active : null);
    setSnap(initialSnap);
    stackApi?.open(id, () => onCloseRef.current());
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      stackApi?.close(id);
      const opener = openerRef.current;
      // The opener can be gone (e.g. a citation target of a node that lost focus): fall back to the surface.
      const target = opener instanceof HTMLElement && opener.isConnected
        ? opener : document.querySelector<HTMLElement>("[data-sheet-return]");
      target?.focus({ preventScroll: true });
    };
    // Opening is the only trigger; initialSnap applies per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const depth = stackApi ? stackApi.stack.indexOf(id) : 0;
  const isTop = !stackApi || depth === stackApi.stack.length - 1;

  useEffect(() => {
    if (!open || !isTop) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, isTop]);

  if (!open) return null;

  // Swipe on the handle: pointer capture, then offset and velocity on release (one snap step per swipe).
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return; // the × handles its own click
    dragRef.current = { y: e.clientY, t: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    dragRef.current = null;
    if (!start) return;
    const offset = e.clientY - start.y;
    const velocity = (offset / Math.max(e.timeStamp - start.t, 1)) * 1000; // px/s
    const next = snapAfterDrag(snapRef.current, offset, velocity);
    if (next === "closed") onCloseRef.current();
    else setSnap(next);
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="false"
      aria-label={label}
      className="fixed inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-xl dark:border-navy-700 dark:bg-navy-900 md:absolute md:inset-y-0 md:left-auto md:right-0 md:w-[400px] md:rounded-none md:border-y-0 md:border-r-0"
      style={{ zIndex: 40 + Math.max(depth, 0) }}
      initial={md ? { x: reduce ? 0 : 40, opacity: reduce ? 1 : 0 } : { height: 0 }}
      animate={md ? { x: 0, opacity: 1, height: "100%" } : { height: SNAP_HEIGHT[snap] }}
      transition={reduce ? { duration: 0 } : { type: "tween", ease: "easeOut", duration: 0.25 }}
    >
      {accent}
      <div
        className="relative flex min-h-11 shrink-0 touch-none items-center justify-between gap-2 px-4"
        onPointerDown={md ? undefined : onPointerDown}
        onPointerUp={md ? undefined : onPointerUp}
        onPointerCancel={() => { dragRef.current = null; }}
      >
        <span aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-slate-300 dark:bg-navy-600 md:hidden" />
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label={`Close ${label.toLowerCase()}`}
          className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full text-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-saffron-500 dark:text-slate-300 dark:hover:bg-navy-800"
        >
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
      {footer && <div className="shrink-0 border-t border-slate-200 px-4 py-2 dark:border-navy-700">{footer}</div>}
    </motion.div>
  );
}
