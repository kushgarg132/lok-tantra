import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { focusRing, labelCaps, motionColors } from "./focus";

export const buttonVariants = cva(
  `inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-line px-5 font-body ${labelCaps} no-underline disabled:cursor-not-allowed disabled:opacity-50 ${motionColors} ${focusRing}`,
  {
    variants: {
      variant: {
        primary: "border-accent bg-accent text-accent-ink hover:opacity-90",
        secondary: "bg-surface text-ink hover:bg-chip",
        ghost: "border-transparent bg-transparent text-ink hover:border-line hover:bg-chip",
      },
      size: { md: "py-2", lg: "min-h-12 px-6 py-3 text-base" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type Variants = VariantProps<typeof buttonVariants>;
type ButtonProps = Variants & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined; ref?: Ref<HTMLButtonElement> };
type LinkProps = Variants & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

/** Renders an `<a>` when given `href`, else a `<button>` (type defaults to "button"). */
export function Button(props: ButtonProps | LinkProps) {
  const { variant, size, className, ...rest } = props;
  const cls = cn(buttonVariants({ variant, size }), className);
  if (rest.href !== undefined) return <a {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)} className={cls} />;
  return <button type="button" {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)} className={cls} />;
}
