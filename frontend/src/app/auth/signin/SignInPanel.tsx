import type { ReactNode } from "react";

/** The glass panel, also shown empty while the form loads, so nothing jumps. */
export const SignInPanel = ({ children }: { children?: ReactNode }) => (
  <div className="flex min-h-[calc(100dvh-10rem)] items-center justify-center px-4 py-8">
    <div className="glass min-h-96 w-full max-w-[420px] rounded-card p-6">{children}</div>
  </div>
);
