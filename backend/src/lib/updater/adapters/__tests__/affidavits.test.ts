import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { applyProposals } from "../../apply/apply";
import { undo } from "../../apply/undo";
import { approveBatch } from "../../bulk";
import { checkUpload } from "../../import";
import { approve } from "../../review";
import { runAdapter } from "../../run";
import { drawSpotCheck } from "../../spot-check";
import { affidavits, onOfficialSite } from "../affidavits";

const PII = readFileSync(join(__dirname, "../__fixtures__/affidavits/pii.json"), "utf8");
const SECRETS = ["Ramlal", "Fictional", "98765", "43210", "Example Colony", "800001", "ABCDE1234F", "Sunita", "Kalpanik", "रामलाल", "काल्पनिक"];
const KEY = "IN-BR:assembly:2025:general", PORTAL = "https://affidavit.eci.gov.in/", T1 = new Date("2026-12-01T00:00:00Z"), T2 = new Date("2026-12-02T00:00:00Z");
const rows = (n: string) => fake.current.rows(n);

// The fake has no relations: the seat's code and the ones the adapter selects sit on the row.
const candidate = (id: string, name: string, seat = 1, over: object = {}) => ({
  id, personId: `p-${id}`, electionId: "e1", status: "contested", partyName: "Example Party", code: `AC-IN-BR-${seat}`,
  jurisdiction: { code: `AC-IN-BR-${seat}`, name: `Seat ${seat}` }, person: { name, aliases: [] }, ...over,
});
const seed = (candidates: object[], extra: object = {}) => {
  fake.current = fakePrisma({ election: [{ id: "e1", type: "assembly", year: 2025, kind: "general", status: "declared", code: "IN-BR" }], candidateRecord: candidates, ...extra } as never);
};
const row = (name: string, over: object = {}) => ({ seat: "AC-IN-BR-1", name, filingUrl: `${PORTAL}show-profile/x`, totalAssets: 100, totalLiabilities: 5, education: "Graduate", caseCount: 0, cases: [], ...over });
const docOf = (list: object[] | string, url = PORTAL, key = KEY) => ({ key, url, contentType: "application/json", body: typeof list === "string" ? list : JSON.stringify({ affidavits: list }) });
const upload = (list: object[], url = PORTAL, key = KEY) =>
  checkUpload({ adapter: "affidavits", file: Buffer.from(JSON.stringify({ affidavits: list })), fileName: "a.json", declaredMime: "application/json", url, key }, [affidavits]).then(() => "accepted", (e: Error) => { if (e.name !== "ImportInvalid") throw e; return e.message; });

beforeEach(() => seed([candidate("c1", "Asha Verma")]));

describe("privacy", () => {
  it("phone, PAN, address and a relative's name are masked in the stored file and in the proposal; the rest of the text stays", async () => {
    const body = await affidavits.importBody!(PII);
    // The runner masks too: a document that never went through importBody().
    await runAdapter(affidavits, { docs: [docOf(PII)], now: T1 });
    const proposal = JSON.stringify(rows("changeProposal")[0].after);
    for (const out of [body, proposal]) {
      for (const secret of SECRETS) expect(out, secret).not.toContain(secret);
      for (const kept of ["FIR 12/2020: rioting", "Complaint 45/2021: cheating", "IPC 147, 149", "BNS 221", "Bail granted", "Pending, charges framed", "विचाराधीन", "Graduate"]) expect(out, kept).toContain(kept);
    }
    expect(JSON.parse(body)).toEqual(JSON.parse(await affidavits.importBody!(body))); // masking twice changes nothing
  });

  it("a 'serious' tag, or any other field, is refused: nothing outside the format is stored", async () => {
    for (const extra of [{ serious: true }, { fatherName: "X" }, { address: "X" }]) expect(await upload([row("Asha Verma", extra)])).toMatch(/Unrecognized key/);
    expect(await upload([row("Asha Verma", { caseCount: 1, cases: [{ text: "x", serious: true }] })])).toMatch(/affidavits\.0\.cases\.0: Unrecognized key\(s\) in object: 'serious'/);
  });

  it("MyNeta stays locked: neither the document nor a filing may be a page of it, and nothing is ever fetched", async () => {
    const net = vi.spyOn(globalThis, "fetch");
    expect(await upload([row("Asha Verma")], "https://myneta.info/Bihar2025/")).toMatch(/must be on a \.gov\.in/);
    expect(await upload([row("Asha Verma", { filingUrl: "https://myneta.info/Bihar2025/candidate.php?candidate_id=1" })])).toMatch(/filingUrl must be the filing/);
    expect(await affidavits.fetch()).toEqual([]);
    expect(net).not.toHaveBeenCalled();
    expect(["https://ceobihar.nic.in/x.pdf", "https://affidavit.eci.gov.in/a"].map(onOfficialSite)).toEqual([true, true]);
    expect(["https://eci.gov.in.example.org/", "javascript:alert(1)", "https://notgov.in/", "https://a:b@eci.gov.in/"].map(onOfficialSite)).toEqual([false, false, false, false]);
  });
});

describe("matching a row to its candidacy", () => {
  const ids = async (list: object[]) => (await affidavits.parse(docOf(list))).map((p) => p.entityId);
  it("by the name, an alias, or the name on the results page", async () => {
    seed([candidate("c1", "Asha Verma"), candidate("c2", "Old Name", 1, { person: { name: "Old Name", aliases: [{ name: "New Name" }] } }), candidate("c3", "Known Member", 2)],
      { externalId: [{ id: "x", entityType: "person", entityId: "p-c3", system: "eci:AC-IN-BR-2:2025:general", value: "ballot name|example party" }] });
    expect(await ids([row("ASHA  VERMA"), row("New Name"), row("Ballot Name", { seat: "AC-IN-BR-2" })])).toEqual(["c1", "c2", "c3"]);
  });

  it("namesakes in one seat need the party; without it, or for a refused nomination, the file is refused without naming anyone", async () => {
    seed([candidate("c1", "Asha Verma"), candidate("c2", "Asha Verma", 1, { partyName: "Other Party" }), candidate("c3", "Ravi Example", 1, { status: "rejected" })]);
    expect(await ids([row("Asha Verma", { party: "Other Party" }), row("Asha Verma", { party: "Example Party" })])).toEqual(["c2", "c1"]);
    const why = await upload([row("Asha Verma"), row("Ravi Example"), row("Nobody Here")]);
    expect(why).toMatch(/no single candidate of that name on record: row 1 \(AC-IN-BR-1\), row 2 \(AC-IN-BR-1\), row 3 \(AC-IN-BR-1\)/);
    expect(why).not.toMatch(/Asha|Ravi|Nobody/);
  });

  it("refuses a candidate listed twice, a seat of another State, an unknown Election and a bad key", async () => {
    expect(await upload([row("Asha Verma"), row("Asha Verma")])).toMatch(/in the file twice: row 2/);
    expect(await upload([row("Asha Verma", { seat: "AC-IN-KL-1" })])).toMatch(/not a seat of IN-BR:assembly:2025:general: row 1/);
    expect(await upload([row("Asha Verma")], PORTAL, "IN-BR:assembly:2020:general")).toMatch(/is not on record/);
    expect(await upload([row("Asha Verma")], PORTAL, "bihar")).toMatch(/the key must be/);
  });
});

describe("review", () => {
  const N = 45, names = Array.from({ length: N }, (_, i) => `Candidate ${String.fromCharCode(65 + (i % 26))}${i < 26 ? "x" : "y"}`);
  const kase = { text: "FIR 1/2020: example", sections: "IPC 1", status: "Pending" };
  const list = (change: (i: number) => object = () => ({})) => names.map((n, i) => row(n, { caseCount: 1, cases: [kase], ...change(i) }));

  it("30 random first imports of an Election are read one by one, the rest is approved together; a correction then applies alone", async () => {
    seed(names.map((n, i) => candidate(`c${i}`, n)));
    const r = await runAdapter(affidavits, { docs: [docOf(list())], now: T1 });
    expect(r).toMatchObject({ status: "held", heldReason: `first import: ${N} to review`, counts: { review: N, applied: 0 } });
    expect(rows("changeProposal").every((p) => (p.failedChecks as string[]).length === 0)).toBe(true);
    const { batchId, sample, total } = await drawSpotCheck({ runId: r.runId, entityType: "affidavit", op: "update", reviewGroup: `Affidavits, ${KEY}` }, "admin");
    expect([sample, total]).toEqual([30, N]);
    await expect(approveBatch(batchId, "admin")).rejects.toThrow(/30 of 30/);
    for (const id of rows("reviewBatch")[0].sampleIds as string[]) await approve(id, "admin");
    expect(await approveBatch(batchId, "admin")).toMatchObject({ applied: N - 30, failed: 0 });
    expect(rows("affidavit")).toHaveLength(N);
    expect(rows("affidavit")[0]).toMatchObject({ totalAssets: BigInt(100), totalLiabilities: BigInt(5), education: "Graduate", caseCount: 1 });
    expect(rows("affidavitCase")[0]).toMatchObject({ position: 1, ...kase });

    const next = await runAdapter(affidavits, { docs: [docOf(list((i) => (i === 0 ? { totalAssets: 200 } : {})))], now: T2 });
    expect(next).toMatchObject({ status: "applied", counts: { applied: 1, review: 0, unchanged: N - 1, checked: N } });
    expect(rows("affidavit").every((a) => +(a.lastCheckedAt as Date) === +T2)).toBe(true);
  });

  it("a case that was not stored before waits again; an undo of the first import removes the affidavit", async () => {
    await runAdapter(affidavits, { docs: [docOf([row("Asha Verma")])], now: T1 });
    const first = rows("changeProposal")[0].id;
    await applyProposals([first], { status: "APPROVED", reviewedBy: "admin" });
    expect(await runAdapter(affidavits, { docs: [docOf([row("Asha Verma", { caseCount: 1, cases: [kase] })])], now: T2 })).toMatchObject({ status: "held", counts: { applied: 0, review: 1 } });
    await undo(first, "admin");
    expect(rows("affidavit")).toEqual([]);
  });

  it("cases that do not add up to the declared count get a failed check, so they are never bulk-approved", async () => {
    await runAdapter(affidavits, { docs: [docOf([row("Asha Verma", { caseCount: 2, cases: [kase] })])], now: T1 });
    expect(rows("changeProposal")[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["cases_mismatch"] });
  });

  it("an upload waits while the Review Queue is full", async () => {
    const waiting = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, source: "x", kind: "source", matchKey: `q${i}`, status: "NEEDS_REVIEW", appliedAt: null, failedChecks: ["overlap"] }));
    seed([candidate("c1", "Asha Verma")], { changeProposal: waiting(49) });
    expect(await upload([row("Asha Verma")])).toBe("accepted");
    seed([candidate("c1", "Asha Verma")], { changeProposal: waiting(50) });
    expect(await upload([row("Asha Verma")])).toMatch(/the Review Queue has 50 open items \(affidavits waits at 50\)/);
  });
});
