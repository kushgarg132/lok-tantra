import { describe, it, expect, vi } from "vitest";
import { fakePrisma } from "@/lib/updater/__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("@/lib/updater/__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));

import { ALERT_RULES } from "../alert-engine";
import { getDataFreshness } from "../freshness";

// Story 5.6: a Source waiting for permission (myneta, "pending") is locked, never fetched: neither stale nor listed as never fetched.
const src = (name: string, permissionStatus: string) => ({ id: name, name, url: `https://${name}.example`, lastFetchedAt: null, fetchCount: 0, status: "active", permissionStatus });

describe("locked Sources", () => {
  it("the stale-data alert and the freshness view skip a pending Source", async () => {
    fake.current = fakePrisma({ source: [src("myneta", "pending"), src("rajya-sabha", "unknown")] } as never);
    const r = await ALERT_RULES.find((x) => x.id === "stale-data")!.check();
    expect(r).toMatchObject({ fired: true, context: { sources: ["rajya-sabha"] } });
    expect((await getDataFreshness()).map((f) => f.source)).toEqual(["rajya-sabha"]);
  });

  it("the stale-data alert skips import-only Sources: hand entry and the manual State rosters (Story 9.6)", async () => {
    fake.current = fakePrisma({ source: [src("hand-entry", "unknown"), src("state-rosters-in-ka", "unknown"), src("state-rosters-in-tn", "unknown")] } as never);
    const r = await ALERT_RULES.find((x) => x.id === "stale-data")!.check();
    expect(r).toMatchObject({ fired: true, context: { sources: ["state-rosters-in-tn"] } });
  });
});
