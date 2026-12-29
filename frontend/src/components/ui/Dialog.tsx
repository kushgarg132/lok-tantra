"use client";

import "@astryxdesign/core/astryx.css";
import { Dialog as AstryxDialog, DialogHeader } from "@astryxdesign/core/Dialog";
import type { ReactNode } from "react";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}

/** Modal dialog: focus trap, Escape and backdrop close. Reach it through dynamic(): it brings Astryx with it. */
export function Dialog({ open, onOpenChange, title, description, children }: DialogProps) {
  return (
    <AstryxDialog isOpen={open} onOpenChange={onOpenChange} width={560} padding={5}>
      <DialogHeader title={title} subtitle={description} onOpenChange={onOpenChange} />
      <div className="mt-4 font-body text-ink">{children}</div>
    </AstryxDialog>
  );
}
