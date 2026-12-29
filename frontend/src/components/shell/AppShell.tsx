"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, ViewTransition, type ReactNode } from "react";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { useAsk } from "@/components/answer/useAsk";
import { BottomNav } from "./BottomNav";
import { ExplainThis } from "./ExplainThis";
import { hasScene, Scene } from "./Scene";
import { SiteFooter } from "./SiteFooter";
import { TopNav } from "./TopNav";

// Loaded on first open, so the dialog and the card code stay out of the first load.
const CommandDialog = dynamic(() => import("./CommandDialog").then((m) => m.CommandDialog));

export function AppShell({ children, coveragePublic = false }: { children: ReactNode; coveragePublic?: boolean }) {
  const [open, setOpenState] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  // The dialog has no trigger of its own, so remember the opener and refocus it on close.
  const setOpen = useCallback((next: boolean | ((o: boolean) => boolean)) => {
    setOpenState((prev) => {
      const v = typeof next === "function" ? next(prev) : next;
      if (v && !prev) opener.current = document.activeElement as HTMLElement | null;
      if (!v && prev) setTimeout(() => opener.current?.focus(), 0);
      return v;
    });
  }, []);
  const [everOpened, setEverOpened] = useState(false);
  useEffect(() => { if (open) setEverOpened(true); }, [open]);
  const { state, ask, retry } = useAsk();
  const pathname = usePathname();
  // Not the path: Ask writes the answer's address into the bar without leaving Home, and that must not remount the page.
  const segment = useSelectedLayoutSegment();

  // The URL's `on` date (spec 5.2), read at submit time so no Suspense boundary is needed.
  const askOn = useCallback((question: string, pick?: string) => {
    ask(question, new URLSearchParams(window.location.search).get("on") ?? undefined, pick);
  }, [ask]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  return (
    <>
      <Scene show={hasScene(pathname)} />
      <TopNav onSearch={() => setOpen(true)} coveragePublic={coveragePublic} />
      <main className="flex-1"><ViewTransition key={segment ?? "/"} default="none" enter="page" exit="page">{children}</ViewTransition></main>
      {/* The footer, not main, keeps the phone space for the floating BottomNav, so it never covers the links. */}
      <SiteFooter className="pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-4" />
      <BottomNav coveragePublic={coveragePublic} />
      <ExplainThis state={state} onAsk={askOn} onRetry={retry} />
      {everOpened && <CommandDialog open={open} onOpenChange={setOpen} state={state} onAsk={askOn} onRetry={retry} />}
    </>
  );
}
