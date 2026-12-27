import { describe, it, expect, vi } from "vitest";
import { fakePrisma } from "@/lib/updater/__tests__/fake-prisma";
import { testAdapter } from "@/lib/updater/__tests__/test-adapter";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("@/lib/updater/__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));

import { ALERT_RULES } from "../alert-engine";
import { cronMaxGapMs, failedFeeds, heldFeeds, silentFeeds } from "../feed-health";

const H = 3600_000, D = 24 * H;
const now = new Date("2026-12-20T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const ad = (id: string, cadence: string, extra: object = {}) => ({ ...testAdapter([]), id, cadence, ...extra });
const run = (source: string, status: string, startedAt: Date, trigger = "schedule") => ({ id: `${source}-${startedAt.getTime()}-${status}`, source, status, startedAt, trigger });
const check = (id: string) => ALERT_RULES.find((r) => r.id === id)!.check();

describe("cronMaxGapMs", () => {
  it("is the longest wait between fires of the adapter cadences", () => {
    expect(cronMaxGapMs("15 */6 * * *")).toBe(6 * H);
    expect(cronMaxGapMs("45 4 * * *")).toBe(D);
    expect(cronMaxGapMs("30 5 * * 2")).toBe(7 * D);
    expect(cronMaxGapMs("0 9 * * 1,4")).toBe(4 * D); // Thu → Mon
    expect(cronMaxGapMs("0 9 * * 1-5")).toBe(3 * D); // Fri → Mon
    expect(cronMaxGapMs("0 0 * * 7")).toBe(7 * D); // 7 = Sunday
    expect(cronMaxGapMs("5/20 * * * *")).toBe(20 * 60_000); // :05 :25 :45, then :05
    expect(cronMaxGapMs("0 9,17 * * *")).toBe(16 * H); // 17:00 → 09:00
  });

  it("is null for a pattern it does not understand (monthly, yearly, malformed)", () => {
    for (const p of ["0 0 1 1 *", "0 0 1 * *", "nonsense", "61 * * * *", "0 25 * * *", "* * * *"]) expect(cronMaxGapMs(p)).toBeNull();
  });
});

describe("feed health (Story 13.3)", () => {
  const daily = ad("daily", "45 4 * * *"), weekly = ad("weekly", "30 5 * * 2");

  it("a Source is silent after more than twice its cadence, from its last scheduled run", async () => {
    fake.current = fakePrisma({ updateRun: [
      run("daily", "applied", ago(2 * D + H)), run("daily", "applied", ago(5 * D)),
      run("weekly", "applied", ago(13 * D)), run("weekly", "applied", ago(H), "import"), // an import does not count as a scheduled run
    ] } as never);
    expect(await silentFeeds(now, [daily, weekly])).toEqual([{ adapterId: "daily", lastRunAt: ago(2 * D + H).toISOString(), cadence: "45 4 * * *" }]);
    fake.current = fakePrisma({ updateRun: [run("weekly", "failed", ago(15 * D))] } as never);
    expect((await silentFeeds(now, [weekly])).map((s) => s.adapterId)).toEqual(["weekly"]);
  });

  it("import-only, manual-only, never-run and permission-locked adapters are never silent", async () => {
    const old = ago(400 * D);
    fake.current = fakePrisma({
      updateRun: ["imp", "man", "locked", "granted"].map((s) => run(s, "applied", old)),
      source: [{ id: "s1", name: "locked", url: "x", permissionStatus: "pending" }, { id: "s2", name: "granted", url: "x", permissionStatus: "granted" }],
    } as never);
    const list = [
      ad("imp", "20 6 * * *", { importOnly: true }), ad("man", "15 5 * * 1", { manualOnly: true }), ad("never", "45 4 * * *"),
      ad("locked", "45 4 * * *", { requiresPermission: true }), ad("granted", "45 4 * * *", { requiresPermission: true }),
    ];
    expect((await silentFeeds(now, list)).map((s) => s.adapterId)).toEqual(["granted"]);
  });

  it("Story 10.7: a feed with nothing due is not silent", async () => {
    fake.current = fakePrisma({ updateRun: [run("daily", "applied", ago(30 * D))] } as never);
    const eci = (due: boolean) => ad("daily", "*/15 * * * *", { due: async () => due });
    expect(await silentFeeds(now, [eci(false)])).toEqual([]);
    expect(await silentFeeds(now, [eci(true)])).toHaveLength(1);
  });

  it("failed: the latest run of each adapter only; held: any held run", async () => {
    fake.current = fakePrisma({ updateRun: [
      run("daily", "failed", ago(D)), run("daily", "applied", ago(H)), // recovered
      run("weekly", "applied", ago(D)), run("weekly", "failed", ago(H), "import"),
      run("other", "failed", ago(H)), // not an adapter given
      run("daily", "held", ago(3 * D)),
    ] } as never);
    expect(await failedFeeds([daily, weekly])).toEqual(["weekly"]);
    expect(await heldFeeds([daily, weekly])).toEqual(["daily"]);
  });

  it("the alert rules fire per kind; a schema mismatch is not also reported as a plain failure", async () => {
    fake.current = fakePrisma({
      updateRun: [run("prs-bills", "failed", ago(H)), run("union-bodies", "failed", ago(H)), run("wikidata-offices", "held", ago(H))],
      alertEvent: [
        { id: "a1", rule: "updater.schema-mismatch", severity: "critical", message: "m", context: { adapterId: "union-bodies" }, resolvedAt: null },
        { id: "a2", rule: "updater.schema-mismatch", severity: "critical", message: "m", context: { adapterId: "cabsec" }, resolvedAt: new Date() },
      ],
    } as never);
    expect(await check("feed-failed")).toMatchObject({ fired: true, context: { adapters: ["prs-bills"] } });
    expect(await check("feed-schema-mismatch")).toMatchObject({ fired: true, context: { adapters: ["union-bodies"] } });
    expect(await check("feed-held")).toMatchObject({ fired: true, context: { adapters: ["wikidata-offices"] } });
    fake.current = fakePrisma({} as never);
    for (const id of ["feed-failed", "feed-schema-mismatch", "feed-held", "feed-silent"]) expect(await check(id)).toEqual({ fired: false });
  });
});
