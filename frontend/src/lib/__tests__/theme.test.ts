import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { readTheme, resolveTheme, THEME_SCRIPT } from "../theme";

/** Runs the real inline script against stubs of the few browser objects it touches. */
function runScript(store: Record<string, string> | "blocked", deviceDark: boolean) {
  const dataset: Record<string, string> = {};
  let darkClass = false;
  runInNewContext(THEME_SCRIPT, {
    localStorage: { getItem: (k: string) => { if (store === "blocked") throw new Error("SecurityError"); return store[k] ?? null; } },
    matchMedia: () => ({ matches: deviceDark }),
    document: { documentElement: { dataset, classList: { toggle: (_c: string, on: boolean) => { darkClass = on; } } } },
  });
  return { dataTheme: dataset.theme, darkClass };
}

describe("theme choice", () => {
  it.each([[null, "system"], ["dark", "dark"], ["light", "light"], ["purple", "system"]])("reads %s as %s", (v, want) => expect(readTheme(v)).toBe(want));

  it("follows the device only on system", () => {
    expect([resolveTheme("system", true), resolveTheme("system", false), resolveTheme("light", true)]).toEqual(["dark", "light", "light"]);
  });

  it.each<[Record<string, string> | "blocked", boolean, string]>([
    [{ theme: "light" }, true, "dark"], // the old key said "light" for everyone, so it is ignored
    [{ "lt-theme": "light" }, true, "light"],
    [{ "lt-theme": "dark" }, false, "dark"],
    ["blocked", true, "dark"],
    [{}, false, "light"],
  ])("inline script: %j, device dark %s, gives %s", (store, deviceDark, want) => {
    expect(runScript(store, deviceDark)).toEqual({ dataTheme: want, darkClass: want === "dark" });
  });
});
