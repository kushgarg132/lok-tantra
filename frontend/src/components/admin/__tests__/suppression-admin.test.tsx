import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiError } from "@/lib/api/client";
import { createdText, errorText, hide, listHidden, notFoundWarning, prefillRef, unhide, whenText } from "../suppression-model";
import { SuppressionTable } from "../SuppressionAdmin";
import type { SuppressionRow } from "@/types/suppression";

const calls: { url: string; init?: RequestInit }[] = [];
let answer: { status: number; body: unknown } = { status: 200, body: {} };
beforeEach(() => {
  calls.length = 0; answer = { status: 200, body: {} };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
  });
});

const row: SuppressionRow = {
  id: "s1", ref: "Person.photoUrl#c1", entityType: "Person", entityId: "c1", field: "photoUrl", reason: "legal notice",
  noticeRef: "LN-7", createdBy: "u1", createdAt: "2026-12-16T10:00:00.000Z",
};

describe("suppression API calls", () => {
  it("lists a page", async () => {
    answer.body = { data: [row], total: 1, limit: 50, offset: 0 };
    expect((await listHidden(50)).data).toEqual([row]);
    expect(calls[0].url).toBe("/api/admin/suppressions?limit=50&offset=50");
  });

  it("hides with a trimmed JSON body, leaving out an empty notice", async () => {
    answer = { status: 201, body: { ...row, entityFound: true } };
    await hide({ ref: " Person.photoUrl#c1 ", reason: " legal notice ", noticeRef: "  " });
    expect(calls[0].init).toMatchObject({ method: "POST", headers: { "content-type": "application/json" } });
    expect(JSON.parse(calls[0].init!.body as string)).toEqual({ ref: "Person.photoUrl#c1", reason: "legal notice" });
  });

  it("shows a 409 or 400 as its reason", async () => {
    answer = { status: 409, body: { error: "Already hidden", reason: "Person.photoUrl#c1 is already hidden" } };
    const e = await hide({ ref: row.ref, reason: "r" }).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(errorText(e)).toBe("Already hidden: Person.photoUrl#c1 is already hidden");
    expect(errorText(new ApiError("x", 404, { error: "Not found" }))).toBe("Not found");
  });

  it("unhide sends DELETE with the id", async () => {
    answer.body = row;
    await unhide("s1");
    expect(calls[0]).toMatchObject({ url: "/api/admin/suppressions/s1", init: { method: "DELETE" } });
  });

  it("texts and prefill", () => {
    expect(notFoundWarning("Tenure.*#t9")).toContain("no row t9");
    expect(createdText({ ref: "Person.*#c1", entityFound: false })).toContain("no row c1");
    expect(createdText({ ref: "Person.*#c1", entityFound: null })).toBe("Hidden: Person.*#c1"); // unknown is not "missing"
    expect(whenText("2026-12-16T10:00:00.000Z")).toBe("2026-12-16 10:00 UTC");
    expect(prefillRef("Person.*#a#b")).toBe("");
    expect(prefillRef("Person.*#c1")).toBe("Person.*#c1");
    expect(prefillRef("javascript:alert(1)")).toBe("");
    expect(prefillRef(null)).toBe("");
  });
});

describe("SuppressionTable", () => {
  it("renders each hidden Fact with an Unhide button", () => {
    const html = renderToStaticMarkup(<SuppressionTable rows={[row]} onUnhide={() => {}} />);
    for (const t of ["Person.photoUrl#c1", "legal notice", "LN-7", "u1", "2026-12-16 10:00 UTC", "Unhide"]) expect(html).toContain(t);
  });

  it("says when nothing is hidden", () => {
    expect(renderToStaticMarkup(<SuppressionTable rows={[]} onUnhide={() => {}} />)).toContain("Nothing is hidden");
  });
});
