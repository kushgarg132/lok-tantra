import { defineTheme } from "@astryxdesign/core/theme";

/**
 * Every colour in the app, as [Refract (light), Dusk (dark)]. After a change run `npm run theme:build -w frontend`
 * and commit the generated files. globals.css maps the Tailwind names (bg, ink, accent…) onto these.
 */
export const loktantraTheme = defineTheme({
  name: "loktantra",
  typography: {
    scale: { base: 16, ratio: 1.2 },
    // The families differ per theme: globals.css sets these variables.
    body: { family: "var(--lt-font-body)", fallbacks: "system-ui, sans-serif" },
    heading: { family: "var(--lt-font-display)", fallbacks: "system-ui, sans-serif", weight: "500" },
  },
  tokens: {
    "--color-accent": ["oklch(46% .12 236)", "oklch(80% .10 274)"],
    "--color-on-accent": ["oklch(99% 0 0)", "oklch(19% .035 274)"],
    "--color-text-accent": ["oklch(46% .12 236)", "oklch(80% .10 274)"],
    "--color-icon-accent": ["oklch(46% .12 236)", "oklch(80% .10 274)"],
    "--color-background-body": ["oklch(98.2% .006 95)", "oklch(19% .02 268)"],
    "--color-background-surface": ["oklch(99.6% .004 220)", "oklch(26% .025 268)"],
    "--color-background-card": ["oklch(99.6% .004 220)", "oklch(26% .025 268)"],
    "--color-background-popover": ["oklch(99.6% .004 220)", "oklch(26% .025 268)"],
    "--color-background-muted": ["oklch(95.5% .01 95)", "oklch(30% .025 268)"],
    "--color-text-primary": ["oklch(23% .035 245)", "oklch(96% .006 75)"],
    "--color-text-secondary": ["oklch(38% .035 245)", "oklch(84% .012 262)"],
    "--color-icon-primary": ["oklch(23% .035 245)", "oklch(96% .006 75)"],
    "--color-icon-secondary": ["oklch(38% .035 245)", "oklch(84% .012 262)"],
    "--color-border": ["oklch(40% .04 240 / .16)", "oklch(100% 0 0 / .13)"],
    "--color-border-emphasized": ["oklch(55% .03 240)", "oklch(62% .02 268)"],
    "--color-border-control": ["oklch(55% .03 240)", "oklch(62% .02 268)"],
    "--size-element-md": "44px",
  },
  components: {
    button: { base: { borderRadius: "9999px" } },
    dialog: { base: { borderRadius: "var(--lt-radius-card)" } },
    "dropdown-menu-item": { base: { minHeight: "44px" } },
    "dropdown-menu-radio": { base: { minHeight: "44px" } },
  },
});
