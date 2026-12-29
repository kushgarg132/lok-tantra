"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { focusRing, motionColors } from "./focus";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog; a new name while open (another office) counts as a new opening. */
  label: string;
  /** Stays in the page: from 1024 px it takes the space the page left for it, and it is in the server's HTML. */
  docked?: boolean;
  /** Pinned below the scrolling body. */
  footer?: ReactNode;
  /** Where focus goes on close (the button that opened it); else the element focused at open. */
  returnFocus?: HTMLElement | null;
  /** False when the page arrives with the sheet open: nobody asked for the focus to move. */
  focusOnOpen?: boolean;
  children: ReactNode;
}

/**
 * A glass bottom sheet of at most 60dvh below 1024 px, a 360 px side panel on the right from there. Not modal: no
 * backdrop, scroll lock or focus trap, so the page behind stays usable. Escape and Close shut the newest one, and focus
 * returns to what opened it.
 */
export function Sheet({ open, onClose, label, docked, footer, returnFocus, focusOnOpen = true, children }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const live = useRef({ onClose, returnFocus, focusOnOpen });
  useEffect(() => { live.current = { onClose, returnFocus, focusOnOpen }; });

  useEffect(() => {
    if (!open || !live.current.focusOnOpen) return;
    // Some browsers don't focus a clicked button: prefer the explicit opener, never <body>.
    const active = document.activeElement;
    if (live.current.returnFocus) opener.current = live.current.returnFocus;
    else if (active !== document.body && !ref.current?.contains(active)) opener.current = active;
    ref.current?.focus({ preventScroll: true });
  }, [open, label]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const sheets = document.querySelectorAll("[data-sheet]");
      if (sheets[sheets.length - 1] !== ref.current || document.querySelector("dialog[open]")) return; // something newer is open
      live.current.onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const el = opener.current ?? live.current.returnFocus;
      if (el instanceof HTMLElement && el.isConnected) el.focus({ preventScroll: true });
      opener.current = null;
    };
  }, [open]);

  if (!open) return null;
  const sheet = (
    <div
      ref={ref}
      data-sheet=""
      role="dialog"
      aria-modal="false"
      aria-label={label}
      tabIndex={-1}
      className={cn(
        "glass fixed inset-x-0 bottom-0 z-50 flex max-h-[60dvh] flex-col rounded-t-card font-body text-ink outline-none",
        "transition-[opacity,translate] duration-(--dur-move) ease-(--ease-standard) starting:translate-y-4 starting:opacity-0",
        "lg:bottom-auto lg:left-auto lg:top-24 lg:max-h-[calc(100dvh-7.5rem)] lg:w-[360px] lg:rounded-card",
        docked ? "lg:sticky lg:right-auto lg:z-10" : "lg:right-4",
      )}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={`${t("ui.close")} ${label}`}
        className={`absolute right-2 top-2 z-10 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full hover:bg-chip ${motionColors} ${focusRing}`}
      >
        <X aria-hidden className="size-5" strokeWidth={1.75} />
      </button>
      <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]", !docked && "pt-14")}>{children}</div>
      {footer && <div className="shrink-0 border-t border-line px-5 py-2">{footer}</div>}
    </div>
  );
  // On its own layer: inside another sheet, `fixed` would measure from that sheet's blur.
  return docked ? sheet : createPortal(sheet, document.body);
}
