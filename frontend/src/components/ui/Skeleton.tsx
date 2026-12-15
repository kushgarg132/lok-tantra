import { cn } from "@/lib/utils";

interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  /** Renders this many stacked bars (the last one shorter). */
  lines?: number;
  className?: string;
}

/** Placeholder bars. Pulse is dropped under reduced motion. */
export function Skeleton({ width = "100%", height = "1rem", lines = 1, className }: SkeletonProps) {
  return (
    <div aria-hidden className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          className="animate-pulse rounded-card bg-line-soft motion-reduce:animate-none"
          style={{ width: lines > 1 && i === lines - 1 ? "60%" : width, height }}
        />
      ))}
    </div>
  );
}
