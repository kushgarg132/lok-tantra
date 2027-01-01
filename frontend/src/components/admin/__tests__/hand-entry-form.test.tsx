import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { handEntryError, handEntryFile, submitHandEntry, type HandEntryForm as Form } from "../import-model";
import { HandEntryForm } from "../HandEntryForm";

// Story 13.6 AC 1: a hand entry typed in a form goes in as a one-entry hand-entry import (Source URL required).

const calls: { url: string; init?: RequestInit }[] = [];
beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ jobId: "1", adapter: "hand-entry", proposals: 2, sha256: "s" }), { status: 202, headers: { "content-type": "application/json" } });
  });
});

const f: Form = { op: "addTenure", office: " union.prime-minister ", qid: "Q1", name: "A Person", personId: "", date: "2026-12-20", url: "https://pib.gov.in/x" };

describe("hand entry", () => {
  it("builds the hand-entry file of each change", () => {
    expect(handEntryFile(f)).toEqual({ entries: [{ op: "addTenure", office: "union.prime-minister", person: { wikidata: "Q1", name: "A Person" }, startDate: "2026-12-20" }] });
    expect(handEntryFile({ ...f, op: "endTenure", personId: "p1" }).entries[0]).toEqual({ op: "endTenure", office: "union.prime-minister", person: { personId: "p1" }, endDate: "2026-12-20" });
    expect(handEntryFile({ ...f, op: "addVacancy" }).entries[0]).toEqual({ op: "addVacancy", office: "union.prime-minister", startsOn: "2026-12-20" });
    expect(handEntryFile({ ...f, op: "endVacancy" }).entries[0]).toEqual({ op: "endVacancy", office: "union.prime-minister", endsOn: "2026-12-20" });
  });

  it("refuses an entry without Source URL, date, office or person", () => {
    expect(handEntryError(f)).toBeNull();
    expect(handEntryError({ ...f, url: " " })).toBe("Source URL is required.");
    expect(handEntryError({ ...f, date: "" })).toBe("Start date is required.");
    expect(handEntryError({ ...f, office: "" })).toBe("Office key is required.");
    expect(handEntryError({ ...f, name: "" })).toMatch(/person id/);
    expect(handEntryError({ ...f, qid: "" })).toBeNull();
    expect(handEntryFile({ ...f, qid: "" }).entries[0]).toMatchObject({ person: { name: "A Person" } });
    expect(handEntryError({ ...f, qid: "", op: "endTenure" })).toMatch(/QID/);
    expect(handEntryError({ ...f, op: "addVacancy", qid: "", name: "" })).toBeNull();
  });

  it("sends it as a hand-entry import with its own key", async () => {
    await submitHandEntry(f, 1700000000000);
    const body = calls[0].init!.body as FormData;
    expect(calls[0].url).toBe("/api/admin/imports");
    expect([body.get("adapter"), body.get("url"), body.get("key")]).toEqual(["hand-entry", "https://pib.gov.in/x", "hand-1700000000000"]);
    const file = body.get("file") as File;
    expect([file.name, file.type]).toEqual(["hand-entry.json", "application/json"]);
    expect(JSON.parse(await file.text())).toEqual(handEntryFile(f));
  });

  it("renders the form with a required Source URL", () => {
    const html = renderToStaticMarkup(<HandEntryForm />);
    expect(html).toContain("Hand entry");
    expect(html).toMatch(/id="he-url" type="url" required/);
  });
});
