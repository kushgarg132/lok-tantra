"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { popSheet, pushSheet } from "./sheet-model";

// One level of stacking max (EXPERIENCE.md); a lower sheet stays mounted, so it keeps its snap and scroll.
// Kept apart from Sheet.tsx (no framer-motion) so the surface can mount it before any sheet loads.

interface StackApi {
  stack: string[];
  open: (id: string, close: () => void) => void;
  close: (id: string) => void;
}
const StackContext = createContext<StackApi | null>(null);

export const useSheetStack = () => useContext(StackContext);

/** Wrap the surface whose sheets may stack (a profile sheet with a citation on top, Story 1.6 AC 9). */
export function SheetStack({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<string[]>([]);
  const stackRef = useRef<string[]>([]);
  const closers = useRef(new Map<string, () => void>());

  const open = useCallback((id: string, close: () => void) => {
    closers.current.set(id, close);
    const r = pushSheet(stackRef.current, id);
    stackRef.current = r.stack;
    setStack(r.stack);
    if (r.replaced) {
      // A third sheet replaces the top one: close it once, outside any state updater.
      const closeReplaced = closers.current.get(r.replaced);
      closers.current.delete(r.replaced);
      closeReplaced?.();
    }
  }, []);

  const close = useCallback((id: string) => {
    closers.current.delete(id);
    stackRef.current = popSheet(stackRef.current, id);
    setStack(stackRef.current);
  }, []);

  const api = useMemo(() => ({ stack, open, close }), [stack, open, close]);
  return <StackContext.Provider value={api}>{children}</StackContext.Provider>;
}
