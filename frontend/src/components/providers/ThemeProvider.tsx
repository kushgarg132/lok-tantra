"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { readTheme, resolveTheme, THEME_KEY, type ThemeSetting } from "@/lib/theme";

interface ThemeContextType {
  theme: ThemeSetting;
  setTheme: (theme: ThemeSetting) => void;
  resolvedTheme: "light" | "dark";
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "system",
  setTheme: () => {},
  resolvedTheme: "light",
});

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // null until the saved choice is read, so the first effect cannot undo what the inline script set.
  const [setting, setSetting] = useState<ThemeSetting | null>(null);
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem(THEME_KEY); } catch { /* storage blocked: follow the device */ }
    setSetting(readTheme(stored));
  }, []);

  useEffect(() => {
    if (!setting) return;
    const root = document.documentElement;
    const device = window.matchMedia("(prefers-color-scheme: dark)");
    function apply() {
      const resolved = resolveTheme(setting!, device.matches);
      setResolvedTheme(resolved);
      root.dataset.theme = resolved;
      root.classList.toggle("dark", resolved === "dark");
    }
    apply();
    device.addEventListener("change", apply);
    return () => device.removeEventListener("change", apply);
  }, [setting]);

  const setTheme = useCallback((next: ThemeSetting) => {
    setSetting(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked: the choice lasts for this visit */ }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme: setting ?? "system", setTheme, resolvedTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
