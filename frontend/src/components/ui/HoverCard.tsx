"use client";

import type { ReactNode } from "react";
import * as RHC from "@radix-ui/react-hover-card";
import { cn } from "@/lib/utils";

interface HoverCardProps {
  /** The trigger; must be a focusable element so keyboard users get the card on focus. */
  trigger: ReactNode;
  children: ReactNode;
  className?: string;
}

export function HoverCard({ trigger, children, className }: HoverCardProps) {
  return (
    <RHC.Root openDelay={200} closeDelay={100}>
      <RHC.Trigger asChild>{trigger}</RHC.Trigger>
      <RHC.Portal>
        <RHC.Content
          sideOffset={6}
          className={cn("z-50 w-72 rounded-card border border-line bg-surface p-3 font-body text-sm text-ink", className)}
        >
          {children}
        </RHC.Content>
      </RHC.Portal>
    </RHC.Root>
  );
}
