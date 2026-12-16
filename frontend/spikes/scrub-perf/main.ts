// Story 3.1 spike (dev-only, never shipped): continuous Time Travel scrub on the real Power Explorer card styles.
import cytoscape from "cytoscape";
import { CANVAS_BG, cardLabel, chipSvg } from "@/components/power-explorer/graph-model";
import { officeNodeStyles } from "@/components/power-explorer/nodes/OfficeNode";
import { personNodeStyles } from "@/components/power-explorer/nodes/PersonNode";
import { stateStyles } from "@/components/power-explorer/nodes/card";
import type { GraphNodeData } from "@/types/power-explorer";

const THEME = "dark" as const;
const FROM = 1947, TO = 2026;
const PARTIES = ["INC", "BJP", "JD", "JP", "CPI(M)", "IND"];

// ── Deterministic mock data ─────────────────────────────────────────────────────
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

interface Tenure { start: number; end: number | null; name: string; photo: string; party: string }
interface Office { id: string; type: "office" | "institution"; label: string; established: number; tenures: Tenure[] }

const params = new URLSearchParams(location.search);
// photos=distinct: every holder has their own image (decode cost on each change); photos=shared: 6 images reused.
const distinctPhotos = params.get("photos") !== "shared";
const photo = (i: number) => {
  const hue = (i * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="hsl(${hue},45%,45%)"/><circle cx="48" cy="38" r="18" fill="hsl(${hue},30%,80%)"/><rect x="18" y="62" width="60" height="34" rx="16" fill="hsl(${hue},30%,80%)"/><text x="6" y="16" font-size="12" fill="#fff">${i}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

let personSeq = 0;
const offices: Office[] = Array.from({ length: 30 }, (_, i) => {
  const type = i < 20 ? "office" : "institution";
  const established = i < 8 ? FROM : FROM + Math.floor(rnd() * 40);
  const tenures: Tenure[] = [];
  if (type === "office") {
    let t = established + rnd() * 2;
    while (t < TO) {
      const len = 1 + rnd() * 7;
      const gap = rnd() < 0.15 ? rnd() * 1.5 : 0; // some vacancies
      const end = t + len >= TO ? null : t + len;
      const n = personSeq++;
      tenures.push({ start: t, end, name: `Holder ${n}`, photo: photo(distinctPhotos ? n : n % 6), party: PARTIES[Math.floor(rnd() * PARTIES.length)] });
      if (end === null) break;
      t = end + gap;
    }
  }
  return { id: `o${i}`, type, label: type === "office" ? `Office ${i}` : `Institution ${i}`, established, tenures };
});
const tenureCount = offices.reduce((a, o) => a + o.tenures.length, 0);

// ── Mock resolver (Story 3.2 builds the real one): startDate inclusive, three Office states ───
function resolve(o: Office, year: number) {
  if (year < o.established) return { state: "not-established" as const, t: null };
  if (o.type === "institution") return { state: "occupied" as const, t: null };
  let lo = 0, hi = o.tenures.length - 1, hit = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (o.tenures[mid].start <= year) { hit = mid; lo = mid + 1; } else hi = mid - 1; }
  const t = hit >= 0 ? o.tenures[hit] : null;
  if (!t || (t.end !== null && t.end < year)) return { state: "vacant" as const, t: null };
  return { state: "occupied" as const, t };
}

function nodeData(o: Office, year: number): GraphNodeData & { cardLabel: string; chip: string | null } {
  const { state, t } = resolve(o, year);
  const n: GraphNodeData = {
    id: o.id, type: o.type, label: o.label, state, personId: t ? t.name : null, occupantName: t?.name ?? null,
    photoUrl: t?.photo ?? null, partyAbbreviation: t?.party ?? null, partyTagSlot: t ? PARTIES.indexOf(t.party) + 1 : null,
    positionId: o.id, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
    tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null,
  };
  const date = `${Math.floor(year)}`;
  return { ...n, cardLabel: cardLabel(n, date), chip: t ? chipSvg(t.party, n.partyTagSlot!, THEME) : null };
}

// ── Graph: 30 nodes, 40 edges (tree of 29 + 11 cross edges) ─────────────────────
const edges: { id: string; source: string; target: string; label: string }[] = [];
for (let i = 1; i < 30; i++) edges.push({ id: `e${i}`, source: `o${Math.floor((i - 1) / 3)}`, target: `o${i}`, label: "appoints" });
for (let k = 0; edges.length < 40; k++) {
  const a = Math.floor(rnd() * 30), b = Math.floor(rnd() * 30);
  if (a !== b) edges.push({ id: `x${k}`, source: `o${a}`, target: `o${b}`, label: "accountable to" });
}

const cy = cytoscape({
  container: document.getElementById("cy"),
  elements: [
    ...offices.map((o) => { const d = nodeData(o, TO); return { group: "nodes" as const, data: d, classes: `${d.type} ${d.state} connected` }; }),
    ...edges.map((e) => ({ group: "edges" as const, data: e })),
  ],
  style: [
    ...officeNodeStyles(THEME), ...personNodeStyles(THEME), ...stateStyles(THEME),
    // lite=1: the floor of a "simplified while dragging" render (no labels, no image layers).
    { selector: "node.lite", style: { label: "", "background-image": "none" } },
    // lite=noimg keeps labels and drops the image layers; lite=nolabel keeps the images and drops labels.
    { selector: "node.noimg", style: { "background-image": "none" } },
    { selector: "node.nolabel", style: { label: "" } },
    { selector: "edge", style: {
      width: 1.5, "curve-style": "bezier", "line-color": "#94a3b8", "target-arrow-shape": "triangle", "target-arrow-color": "#94a3b8",
      label: "data(label)", "font-size": 10, color: "#94a3b8", "text-margin-y": -10, "text-background-color": CANVAS_BG[THEME],
      "text-background-opacity": 1, "text-background-padding": "2px",
    } },
    { selector: "edge.lite, edge.nolabel", style: { label: "" } },
  ] as cytoscape.StylesheetJson,
  layout: { name: "breadthfirst", roots: ["o0"], directed: false, spacingFactor: 1.15, avoidOverlap: true, animate: false } as cytoscape.LayoutOptions,
  minZoom: 0.1,
  // Variants: pr=1 renders at 1 device pixel per CSS pixel; webgl=1 uses Cytoscape's WebGL renderer (3.31+, experimental).
  ...(params.get("pr") ? { pixelRatio: Number(params.get("pr")) } : {}),
  ...(params.get("webgl") === "1" ? { renderer: { name: "canvas", webgl: true } } : {}),
} as cytoscape.CytoscapeOptions);
document.body.style.background = CANVAS_BG[THEME];
const LITE = ({ "1": " lite", noimg: " noimg", nolabel: " nolabel" } as Record<string, string>)[params.get("lite") ?? ""] ?? "";
if (LITE) cy.elements().addClass(LITE.trim());

// ── Scrub tick: resolve, then update only nodes whose occupant or state changed ─
const last = new Map<string, string>();
offices.forEach((o) => { const { state, t } = resolve(o, TO); last.set(o.id, `${state}|${t?.name ?? ""}`); });

const stats = { ticks: 0, changed: 0, handlerMs: [] as number[], latencyMs: [] as number[] };
let pendingInputAt: number | null = null;

function tick(year: number) {
  const t0 = performance.now();
  let changed = 0;
  cy.batch(() => {
    for (const o of offices) {
      const { state, t } = resolve(o, year);
      const key = `${state}|${t?.name ?? ""}`;
      if (last.get(o.id) === key) continue;
      last.set(o.id, key);
      const d = nodeData(o, year);
      const n = cy.$id(o.id);
      n.data(d);
      n.classes(`${d.type} ${d.state} connected${LITE}`);
      changed++;
    }
  });
  stats.handlerMs.push(performance.now() - t0);
  stats.ticks++;
  stats.changed += changed;
  return changed;
}

// The first render after an input closes that input's latency (input → nodes drawn).
cy.on("render", () => {
  if (pendingInputAt !== null) { stats.latencyMs.push(performance.now() - pendingInputAt); pendingInputAt = null; }
});

const range = document.getElementById("scrub") as HTMLInputElement;
range.min = String(FROM); range.max = String(TO); range.step = "0.01"; range.value = String(TO);
range.addEventListener("input", () => {
  const changed = tick(Number(range.value));
  // Only a tick that changed something has a render to wait for.
  if (changed && pendingInputAt === null) pendingInputAt = performance.now();
});

// ── Bench driver: one input event per animation frame, like a finger drag ───────
const q = (xs: number[], p: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

async function bench(durationMs: number, from = TO, to = FROM) {
  stats.ticks = 0; stats.changed = 0; stats.handlerMs = []; stats.latencyMs = []; pendingInputAt = null;
  const frames: number[] = [];
  await new Promise<void>((done) => {
    const start = performance.now();
    let prev = start;
    const step = (now: number) => {
      frames.push(now - prev); prev = now;
      const p = Math.min(1, (now - start) / durationMs);
      range.value = String(from + (to - from) * p);
      range.dispatchEvent(new Event("input", { bubbles: true }));
      if (p < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });
  await new Promise((r) => setTimeout(r, 300)); // let the last render land
  const f = frames.slice(1);
  return {
    durationMs, frames: f.length, fps: Math.round((f.length / f.reduce((a, b) => a + b, 0)) * 1000 * 10) / 10,
    frameP50: q(f, 0.5), frameP95: q(f, 0.95), frameMax: Math.max(...f),
    ticks: stats.ticks, changedPerTick: Math.round((stats.changed / Math.max(1, stats.ticks)) * 100) / 100,
    handlerP50: q(stats.handlerMs, 0.5), handlerP95: q(stats.handlerMs, 0.95),
    latencySamples: stats.latencyMs.length, latencyP50: q(stats.latencyMs, 0.5), latencyP95: q(stats.latencyMs, 0.95), latencyMax: Math.max(0, ...stats.latencyMs),
  };
}

(window as unknown as { __bench: typeof bench; __info: unknown }).__bench = bench;
(window as unknown as { __info: unknown }).__info = { nodes: cy.nodes().length, edges: cy.edges().length, tenures: tenureCount, distinctPhotos, variant: location.search };
