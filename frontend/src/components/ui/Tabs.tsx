"use client";

import type { ReactNode } from "react";
import * as RTabs from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";
import { focusRing, labelCaps, motionColors } from "./focus";

export interface TabItem {
  value: string;
  label: string;
  content: ReactNode;
}

interface TabsProps {
  items: TabItem[];
  defaultValue?: string;
  /** Accessible name of the tab list. */
  label: string;
}

export function Tabs({ items, defaultValue, label }: TabsProps) {
  return (
    <RTabs.Root defaultValue={defaultValue ?? items[0]?.value}>
      <RTabs.List aria-label={label} className="flex border-b border-line">
        {items.map((it) => (
          <RTabs.Trigger
            key={it.value}
            value={it.value}
            className={cn(
              `min-h-11 min-w-11 cursor-pointer border-b-2 border-transparent px-4 font-body text-ink-muted ${labelCaps} ${motionColors} ${focusRing}`,
              "hover:text-ink data-[state=active]:border-accent data-[state=active]:text-ink",
            )}
          >
            {it.label}
          </RTabs.Trigger>
        ))}
      </RTabs.List>
      {items.map((it) => (
        <RTabs.Content key={it.value} value={it.value} className={cn("pt-4", focusRing)}>
          {it.content}
        </RTabs.Content>
      ))}
    </RTabs.Root>
  );
}
