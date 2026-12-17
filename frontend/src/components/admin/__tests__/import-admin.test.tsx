import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MAX_IMPORT_BYTES, type ImportAdapter, type ImportRun } from "@/types/import";
import { acceptedText, acceptOf, formError, listAdapters, listImports, sizeText, statusText, upload } from "../import-model";
import { errorText } from "../suppression-model";
import { ImportTable } from "../ImportAdmin";

const calls: { url: string; init?: RequestInit }[] = [];
let answer: { status: number; body: unknown };
beforeEach(() => {
  calls.length = 0; answer = { status: 200, body: {} };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
  });
});

const wiki: ImportAdapter = { id: "wikidata-offices", importTypes: ["json", "csv"], needsKey: true, keyHint: "Wikidata QID" };
const file = new File(["{}"], "Q1.json", { type: "application/json" });
const form = { adapter: wiki.id, url: " https://example.org/x ", key: " Q1 ", file };

describe("upload", () => {
  it("sends multipart with the custom header and no content-type of its own", async () => {
    answer = { status: 202, body: { jobId: "1", adapter: wiki.id, proposals: 3, sha256: "s" } };
    expect(acceptedText(await upload(form))).toContain("3 proposed change(s) for wikidata-offices");
    const { url, init } = calls[0];
    expect(url).toBe("/api/admin/imports");
    expect(init).toMatchObject({ method: "POST", headers: { "x-loktantra-import": "1" } });
    const body = init!.body as FormData;
    expect([body.get("adapter"), body.get("url"), body.get("key"), (body.get("file") as File).name]).toEqual([wiki.id, "https://example.org/x", "Q1", "Q1.json"]);
  });

  it("leaves out an empty key, and shows the API's reason", async () => {
    answer = { status: 400, body: { error: "Invalid import", reason: "the file content is not json" } };
    const e = await upload({ ...form, key: " " }).catch((x) => x);
    expect((calls[0].init!.body as FormData).has("key")).toBe(false);
    expect(errorText(e)).toBe("Invalid import: the file content is not json");
  });
});

describe("form and texts", () => {
  it("checks before sending: source, file, size, key", () => {
    expect(formError(form, undefined)).toMatch(/source/);
    expect(formError({ ...form, file: null }, wiki)).toMatch(/file/);
    expect(formError({ ...form, file: { size: MAX_IMPORT_BYTES + 1 } as File }, wiki)).toMatch(/20 MB/);
    expect(formError({ ...form, file: { size: MAX_IMPORT_BYTES } as File }, wiki)).toBeNull();
    expect(formError({ ...form, key: " " }, wiki)).toBe("Key is required: Wikidata QID");
    expect(formError({ ...form, key: "" }, { ...wiki, needsKey: false })).toBeNull();
  });

  it("formats", () => {
    expect(acceptOf(wiki)).toBe(".json,.csv");
    expect(acceptOf()).toBe("");
    expect([sizeText(10), sizeText(2048), sizeText(3 * 1024 * 1024)]).toEqual(["1 KB", "2 KB", "3.0 MB"]);
    expect(statusText({ status: "held", heldReason: "rows 7 < 80% of 10 (a)" })).toBe("held: rows 7 < 80% of 10 (a)");
  });

  it("lists", async () => {
    await listImports(20); await listAdapters();
    expect(calls.map((c) => c.url)).toEqual(["/api/admin/imports?limit=20&offset=20", "/api/admin/imports/adapters"]);
  });
});

describe("ImportTable", () => {
  const run: ImportRun = {
    id: "r1", source: wiki.id, status: "held", heldReason: "rows 7 < 80% of 10 (Q1)", startedAt: "2026-12-17T10:00:00.000Z", finishedAt: null,
    importMeta: { fileName: "Q1.json", size: 2048, sha256: "s", url: "https://example.org", key: "Q1", uploadedBy: "u" },
  };
  it("shows file, key, result and a review link for a held run", () => {
    const html = renderToStaticMarkup(<ImportTable rows={[run]} />);
    for (const t of ["Q1.json", "2 KB", "rows 7 &lt; 80% of 10", "2026-12-17 10:00 UTC", 'href="/admin/updates"']) expect(html).toContain(t);
    expect(renderToStaticMarkup(<ImportTable rows={[{ ...run, status: "applied", heldReason: null }]} />)).not.toContain("/admin/updates");
    expect(renderToStaticMarkup(<ImportTable rows={[]} />)).toContain("No imports yet");
  });
});
