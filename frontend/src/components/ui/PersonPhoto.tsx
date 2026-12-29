"use client";

import type { Photo } from "@/types/photo";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { focusRing } from "./focus";

const SIZE = {
  sm: { px: 40, box: "h-10 w-10 rounded-lg text-sm" },
  md: { px: 64, box: "h-16 w-16 rounded-xl text-xl" },
  lg: { px: 128, box: "h-32 w-32 rounded-card text-4xl" },
} as const;

const TITLES = /^(dr|shri|smt|shrimati|sushri|justice|prof|adv|mr|mrs|ms|km|kumari)$/i;

/** First and last initial: "Dr. S. Jaishankar" is SJ. */
export function initialsOf(name: string): string {
  const words = name.replace(/\([^)]*\)/g, " ").split(/[\s.]+/).filter((w) => w && !TITLES.test(w));
  return Array.from(new Set([0, words.length - 1])).map((i) => Array.from(words[i] ?? "")[0] ?? "").join("").toUpperCase();
}

/** A person's stored photo, or initials: never a guessed photo. The name stands beside it, so the picture itself is silent. */
export function PersonPhoto({ name, photo, size, className }: { name: string; photo: Photo | null; size: keyof typeof SIZE; className?: string }) {
  const { px, box } = SIZE[size];
  const picture = (
    <span aria-hidden="true" className={cn("relative flex shrink-0 select-none items-center justify-center overflow-hidden bg-chip font-display font-medium text-ink-muted", box, className)}>
      {initialsOf(name)}
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element -- stored at the size shown, on our own server
        <img key={photo.small} src={size === "lg" ? photo.large : photo.small} alt="" width={px} height={px} loading={size === "lg" ? "eager" : "lazy"} decoding="async"
          className="absolute inset-0 h-full w-full object-cover" onError={(e) => { e.currentTarget.hidden = true; }} />
      )}
    </span>
  );
  if (size !== "lg" || !photo) return picture;
  return (
    <figure className="m-0 w-32 shrink-0">
      {picture}
      <figcaption className="mt-1 break-words text-xs text-ink-muted">
        {t("person.photoBy", { author: photo.author })}, <a href={photo.page} className={`text-ink-muted underline ${focusRing}`}>{photo.licence}</a>
      </figcaption>
    </figure>
  );
}
