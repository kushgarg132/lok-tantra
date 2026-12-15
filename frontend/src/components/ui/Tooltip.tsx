"use client";

import type { ReactNode } from "react";
import * as RT from "@radix-ui/react-tooltip";

interface TooltipProps {
  /** Short text; the trigger must be focusable. */
  content: string;
  children: ReactNode;
}

export function Tooltip({ content, children }: TooltipProps) {
  return (
    <RT.Provider delayDuration={300}>
      <RT.Root>
        <RT.Trigger asChild>{children}</RT.Trigger>
        <RT.Portal>
          <RT.Content sideOffset={6} className="z-50 rounded-card border border-line bg-ink px-2 py-1 font-body text-xs text-bg">
            {content}
          </RT.Content>
        </RT.Portal>
      </RT.Root>
    </RT.Provider>
  );
}
