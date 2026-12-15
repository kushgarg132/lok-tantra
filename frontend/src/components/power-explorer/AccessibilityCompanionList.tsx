"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import { connectionText, connectionsOf, focusAnnouncement } from "./connections";

/**
 * Screen-reader and keyboard route through the Power Graph (Story 1.7, UX-DR18): the Focused node's connections as
 * buttons, superior -> peer -> subordinate. Visually hidden until keyboard focus enters it (then a small panel, so
 * the focus stays visible); activating an item focuses that node, which moves the camera and expands it.
 */
export function AccessibilityCompanionList() {
  const { nodes, edges, focusedNodeId, expandingNodeIds, focusNode } = usePowerExplorerStore();
  const focused = nodes.find((n) => n.id === focusedNodeId) ?? null;
  const items = useMemo(() => connectionsOf(focusedNodeId, nodes, edges), [focusedNodeId, nodes, edges]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fromList = useRef(false);

  // Live region: the Focused node when it changes (not on the first load); "N connections loaded" after an expand.
  const [announcement, setAnnouncement] = useState("");
  const lastFocus = useRef<string | null>(null);
  const lastCount = useRef(0);
  useEffect(() => {
    if (!focused) return;
    if (lastFocus.current === null) {
      lastFocus.current = focused.id; // first load: nothing to announce
    } else if (lastFocus.current !== focused.id) {
      lastFocus.current = focused.id;
      setAnnouncement(focusAnnouncement(focused, items.length));
    } else if (items.length > lastCount.current) {
      setAnnouncement(`${items.length} connection${items.length === 1 ? "" : "s"} loaded.`);
    }
    lastCount.current = items.length;
  }, [focused, items.length]);

  // The activated button is gone once the list shows the new node's connections: keep focus on the heading.
  useEffect(() => {
    if (!fromList.current) return;
    fromList.current = false;
    headingRef.current?.focus();
  }, [focusedNodeId]);

  const loading = !!focusedNodeId && expandingNodeIds.includes(focusedNodeId);

  return (
    <>
      <p aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</p>
      {focused && (
        <nav
          aria-label="Graph connections"
          className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:bottom-4 focus-within:left-4 focus-within:z-30 focus-within:max-h-[40vh] focus-within:w-[min(22rem,calc(100%-2rem))] focus-within:overflow-y-auto focus-within:rounded-xl focus-within:border focus-within:border-slate-200 focus-within:bg-white focus-within:p-3 focus-within:shadow-lg dark:focus-within:border-navy-700 dark:focus-within:bg-navy-900"
        >
          <h2 ref={headingRef} tabIndex={-1} className="mb-2 text-sm font-semibold outline-hidden">
            Connections of {focused.label}{loading ? " (loading)" : ""}
          </h2>
          {items.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">No connections loaded for {focused.label}.</p>
          ) : (
            <ul className="space-y-1">
              {items.map((c) => (
                <li key={c.nodeId}>
                  <button
                    type="button"
                    onClick={() => { fromList.current = true; void focusNode(c.nodeId); }}
                    className="min-h-11 w-full rounded-lg px-2 text-left text-sm hover:bg-slate-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-saffron-500 dark:hover:bg-navy-800"
                  >
                    {connectionText(c)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
      )}
    </>
  );
}
