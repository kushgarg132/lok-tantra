import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createSearch, moveIndex, resultMeta, searchable, searchPath, searchProvenance, type SearchPage, type SearchState } from "../search-model";
import type { GraphSearchResult } from "@/types/power-explorer";

const r = (over: Partial<GraphSearchResult> = {}): GraphSearchResult => ({
  nodeId: "pm", type: "office", label: "Prime Minister of India", state: "occupied", occupantName: "Narendra Modi", partyAbbreviation: "BJP",
  matchField: "title", tenureStartDate: "2014-05-26", tenureEndDate: null, startDateApproximate: false, ...over,
});
const page = (data: GraphSearchResult[], total = data.length, offset = 0): SearchPage => ({ data, meta: { total, limit: 20, offset } });

describe("search model (Story 4.2)", () => {
  it("only queries of 2+ characters after trimming are sent; the path encodes the query", () => {
    expect(searchable(" a ")).toBe(false);
    expect(searchable("pm")).toBe(true);
    expect(searchPath(" lok & sabha ", "2014-05-26", 20)).toBe("/api/graph/search?q=lok%20%26%20sabha&date=2014-05-26&limit=20&offset=20");
  });

  it("row text: holder and party, the state when not held, and why it matched", () => {
    expect(resultMeta(r())).toBe("Narendra Modi · BJP");
    expect(resultMeta(r({ partyAbbreviation: null }))).toBe("Narendra Modi");
    expect(resultMeta(r({ matchField: "person" }))).toBe("Narendra Modi · BJP · Matched holder");
    expect(resultMeta(r({ matchField: "party" }))).toBe("Narendra Modi · BJP · Matched party");
    expect(resultMeta(r({ state: "vacant", occupantName: null }))).toBe("Vacant");
    expect(resultMeta(r({ state: "not-established", occupantName: null }))).toBe("Not yet established");
    expect(resultMeta(r({ type: "institution", occupantName: null, partyAbbreviation: null }))).toBe("");
    expect(searchProvenance("1950-01-26")).toBe("Power Graph · 1950-01-26 · Search");
  });

  it("↑/↓ clamp to the rows; none is -1", () => {
    expect(moveIndex(0, "ArrowDown", 3)).toBe(1);
    expect(moveIndex(2, "ArrowDown", 3)).toBe(2);
    expect(moveIndex(0, "ArrowUp", 3)).toBe(0);
    expect(moveIndex(1, "Enter", 3)).toBe(1);
    expect(moveIndex(0, "ArrowDown", 0)).toBe(-1);
  });
});

describe("createSearch (Story 4.2)", () => {
  let states: SearchState[];
  const last = () => states[states.length - 1];
  beforeEach(() => { vi.useFakeTimers(); states = []; });
  afterEach(() => { vi.useRealTimers(); });

  it("debounces 300 ms: only the last keystroke is sent", async () => {
    const fetchPage = vi.fn(async () => page([r()]));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("pr", "2020-01-01");
    s.input("pri", "2020-01-01");
    await vi.advanceTimersByTimeAsync(299);
    expect(fetchPage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(searchPath("pri", "2020-01-01"));
    expect(last()).toMatchObject({ status: "results", query: "pri", total: 1 });
  });

  it("a short query goes idle and sends nothing", async () => {
    const fetchPage = vi.fn(async () => page([r()]));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("p", "2020-01-01");
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchPage).not.toHaveBeenCalled();
    expect(last()).toEqual({ status: "idle" });
  });

  it("latest wins: an older answer arriving last is dropped, also after the query was cleared", async () => {
    const answers: Array<(p: SearchPage) => void> = [];
    const fetchPage = vi.fn(() => new Promise<SearchPage>((res) => answers.push(res)));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("old", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    s.input("new", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    answers[1](page([r({ nodeId: "new" })]));
    await vi.advanceTimersByTimeAsync(0);
    answers[0](page([r({ nodeId: "old" })]));
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toMatchObject({ status: "results", query: "new", results: [{ nodeId: "new" }] });

    s.input("x", "2020-01-01"); // cleared below the minimum
    s.input("again", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    s.input("", "2020-01-01");
    answers[2](page([r()]));
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toEqual({ status: "idle" });
  });

  it("no match is the empty state", async () => {
    const s = createSearch({ fetchPage: async () => page([]), onState: (x) => states.push(x) });
    s.input("zzqq", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    expect(last()).toMatchObject({ status: "empty", query: "zzqq", results: [] });
  });

  it("Show more appends the next page and stops at the total; a new query starts over", async () => {
    const fetchPage = vi.fn(async (path: string) =>
      path.includes("offset=0") ? page([r({ nodeId: "a" }), r({ nodeId: "b" })], 3) : page([r({ nodeId: "c" })], 3, 2));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("minister", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    s.more();
    expect(last()).toMatchObject({ status: "pending", results: [{ nodeId: "a" }, { nodeId: "b" }], total: 3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchPage).toHaveBeenLastCalledWith(searchPath("minister", "2020-01-01", 2));
    expect(last()).toMatchObject({ status: "results", total: 3 });
    expect((last() as { results: GraphSearchResult[] }).results.map((x) => x.nodeId)).toEqual(["a", "b", "c"]);
    s.more(); // all shown
    expect(fetchPage).toHaveBeenCalledTimes(2);
    s.input("prime", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchPage).toHaveBeenLastCalledWith(searchPath("prime", "2020-01-01", 0));
  });

  it("a page that repeats shown rows skips them; one with nothing new ends the list", async () => {
    const fetchPage = vi.fn(async (path: string) =>
      path.includes("offset=0") ? page([r({ nodeId: "a" }), r({ nodeId: "b" })], 4)
        : path.includes("offset=2") ? page([r({ nodeId: "b" }), r({ nodeId: "c" })], 4, 2) : page([r({ nodeId: "c" })], 4, 3));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("minister", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    s.more();
    await vi.advanceTimersByTimeAsync(0);
    expect((last() as { results: GraphSearchResult[] }).results.map((x) => x.nodeId)).toEqual(["a", "b", "c"]);
    s.more();
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toMatchObject({ status: "results", total: 3 }); // nothing new: no Show more any more
    s.more();
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it("a new keystroke drops the answer still in flight for the previous text", async () => {
    let resolve!: (p: SearchPage) => void;
    const fetchPage = vi.fn(() => new Promise<SearchPage>((res) => { resolve = res; }));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("prime", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    s.input("primo", "2020-01-01"); // still in its debounce window
    resolve(page([r()]));
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toMatchObject({ status: "pending", query: "prime" });
  });

  it("a failure is the error state; Retry re-sends the same request", async () => {
    const fetchPage = vi.fn().mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce(page([r()]));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("modi", "2020-01-01");
    await vi.advanceTimersByTimeAsync(300);
    expect(last()).toMatchObject({ status: "error", query: "modi" });
    s.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage.mock.calls[1][0]).toBe(fetchPage.mock.calls[0][0]);
    expect(last()).toMatchObject({ status: "results" });
  });

  it("dispose drops a pending timer and any answer in flight", async () => {
    const fetchPage = vi.fn(async () => page([r()]));
    const s = createSearch({ fetchPage, onState: (x) => states.push(x) });
    s.input("modi", "2020-01-01");
    s.dispose();
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchPage).not.toHaveBeenCalled();
  });
});
