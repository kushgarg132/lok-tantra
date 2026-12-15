"use client";

import type { ReactNode } from "react";
import * as RD from "@radix-ui/react-dialog";
import { t } from "@/lib/i18n";
import { focusRing, motionColors } from "./focus";

interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Optional trigger element (must be focusable). */
  trigger?: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
}

/** Modal dialog: focus trap, Escape and backdrop close, focus returns to the trigger. */
export function Dialog({ open, onOpenChange, trigger, title, description, children }: DialogProps) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RD.Trigger asChild>{trigger}</RD.Trigger>}
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 bg-ink/40" />
        <RD.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-card border border-line bg-surface p-5 text-ink"
        >
          <RD.Title className="pr-10 font-display text-xl font-semibold">{title}</RD.Title>
          {description ? (
            <RD.Description className="mt-1 font-body text-sm text-ink-muted">{description}</RD.Description>
          ) : null}
          <div className="mt-4 font-body">{children}</div>
          <RD.Close
            aria-label={t("ui.close")}
            className={`absolute right-2 top-2 flex size-11 cursor-pointer items-center justify-center rounded-card text-xl hover:bg-chip ${motionColors} ${focusRing}`}
          >
            ×
          </RD.Close>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
