export type ThemeSetting = "system" | "light" | "dark";

export const THEME_OPTIONS = [
  { value: "system", label: "theme.system" },
  { value: "light", label: "theme.light" },
  { value: "dark", label: "theme.dark" },
] as const;

/** Not "theme": the old app saved "light" there for every visitor, which was never a choice. */
export const THEME_KEY = "lt-theme";

export const readTheme = (stored: string | null): ThemeSetting => (stored === "light" || stored === "dark" ? stored : "system");

export const resolveTheme = (setting: ThemeSetting, deviceDark: boolean): "light" | "dark" =>
  setting === "system" ? (deviceDark ? "dark" : "light") : setting;

/**
 * Runs inline before the first paint, so the page never flashes the other theme. `data-theme` drives the
 * theme's CSS; the `dark` class is for old pages that use Tailwind's `dark:`. ThemeProvider sets the same two.
 */
export const THEME_SCRIPT = `(function(){var s=null;try{s=localStorage.getItem("${THEME_KEY}")}catch(e){}var d=s==="dark"||(s!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches),r=document.documentElement;r.dataset.theme=d?"dark":"light";r.classList.toggle("dark",d)})()`;
