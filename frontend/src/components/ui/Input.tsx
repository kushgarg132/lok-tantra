import { useId, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { focusRing, labelCaps, motionColors } from "./focus";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Keep the label for screen readers only. */
  hideLabel?: boolean;
}

export function Input({ label, hideLabel, className, id, ...rest }: InputProps) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className={cn(labelCaps, "text-ink-muted", hideLabel && "sr-only")}>{label}</label>
      <input
        id={inputId}
        className={cn(
          `min-h-11 w-full rounded-card border border-line bg-surface px-3 font-body text-base text-ink placeholder:text-ink-muted ${motionColors} ${focusRing}`,
          className,
        )}
        {...rest}
      />
    </div>
  );
}
