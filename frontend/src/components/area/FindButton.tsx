"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/i18n";

/** The button of a search form; says so while the answer is on its way. */
export function FindButton({ variant }: { variant?: "secondary" }) {
  const { pending } = useFormStatus();
  return <Button type="submit" variant={variant} aria-disabled={pending}>{t(pending ? "area.finding" : "area.find")}</Button>;
}
