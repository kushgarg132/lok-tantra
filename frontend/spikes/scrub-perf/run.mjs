// Story 3.1 spike harness: bundles main.ts, runs it in mobile-emulated Chromium under CPU throttles, prints the results.
// Usage (from frontend/): node spikes/scrub-perf/run.mjs [--out results.json]
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "dist");
mkdirSync(dist, { recursive: true });
await build({
  entryPoints: [join(here, "main.ts")], bundle: true, format: "iife", target: "es2020", minify: true,
  outfile: join(dist, "bundle.js"), tsconfig: join(here, "../../tsconfig.json"), logLevel: "warning",
});
writeFileSync(join(dist, "index.html"), `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%}#cy{position:absolute;inset:0 0 56px 0}#scrub{position:absolute;left:12px;right:12px;bottom:16px}</style>
<div id="cy"></div><input id="scrub" type="range" aria-label="Time Travel"><script src="bundle.js"></script>`);

const RATES = process.argv.includes("--rates") ? process.argv[process.argv.indexOf("--rates") + 1].split(",").map(Number) : [1, 2, 4, 6];
const RUNS = [
  { name: "sweep 6s", durationMs: 6000 },
  { name: "fling 2s", durationMs: 2000 },
];
// Each variant is a query string: photos=distinct|shared, pr=<pixelRatio>, webgl=1. Override with --variants "a;b".
const VARIANTS = process.argv.includes("--variants")
  ? process.argv[process.argv.indexOf("--variants") + 1].split(";")
  : ["photos=distinct", "photos=shared"];

// WebGL needs a GL backend: SwiftShader (software) on this GPU-less VM, so its numbers are a floor, not a phone.
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const results = [];
for (const photos of VARIANTS) {
  for (const rate of RATES) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await page.goto(`file://${join(dist, "index.html")}?${photos}`);
    await page.waitForFunction(() => typeof window.__bench === "function");
    const info = await page.evaluate(() => window.__info);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    await cdp.send("Performance.enable");
    await page.evaluate(() => window.__bench(1000)); // warm-up: image decode caches, JIT
    for (const run of RUNS) {
      const m0 = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
      const r = await page.evaluate((d) => window.__bench(d), run.durationMs);
      const m1 = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
      const perTick = (k) => Math.round(((m1[k] - m0[k]) * 1000 / Math.max(1, r.ticks)) * 100) / 100; // seconds → ms per tick
      results.push({ photos, rate, run: run.name, ...info, ...r, scriptMsPerTick: perTick("ScriptDuration"), taskMsPerTick: perTick("TaskDuration") });
    }
    await ctx.close();
  }
}
await browser.close();

const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : null;
if (out) writeFileSync(out, JSON.stringify(results, null, 2));
const r1 = (x) => Math.round(x * 10) / 10;
console.log("variant                  cpu  run       fps   frame p50/p95/max ms   input→drawn p50/p95/max ms   handler p95 ms  script/task ms per tick  changed/tick");
for (const r of results) {
  console.log(`${r.photos.padEnd(24)} ${String(r.rate + "x").padEnd(4)} ${r.run.padEnd(9)} ${String(r.fps).padStart(5)}   ${[r.frameP50, r.frameP95, r.frameMax].map(r1).join("/").padEnd(20)}   ${[r.latencyP50, r.latencyP95, r.latencyMax].map(r1).join("/").padEnd(26)}   ${String(r1(r.handlerP95)).padEnd(14)}  ${r.scriptMsPerTick}/${r.taskMsPerTick}`.padEnd(150) + `  ${r.changedPerTick}`);
}
