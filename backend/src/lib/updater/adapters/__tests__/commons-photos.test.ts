import { readFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { runAdapter } from "../../run";
import { commonsPhotos, readMembers, type PhotoList } from "../commons-photos";

const wiki = (f: string) => readFileSync(join(__dirname, "../__fixtures__/commons-photos", `${f}.wiki`), "utf8");
const FILE = (f: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${f}?width=400`;

describe("readMembers", () => {
  it("reads State, seat and article from the Lok Sabha list, past the vacant row", () => {
    const rows = readMembers(wiki("lok-sabha"));
    expect(rows).toContainEqual({ state: "Goa", seat: "North Goa", article: "Shripad Naik" });
    expect(rows).toContainEqual({ state: "Jammu and Kashmir", seat: "Udhampur", article: "Jitendra Singh Rana" });
    expect(rows).toContainEqual({ state: "Andaman and Nicobar Islands", seat: "Andaman and Nicobar Islands", article: "Bishnu Pada Ray" });
    expect(rows.some((r) => /vacan|party|constituency/i.test(r.article))).toBe(false);
  });
  it("reads State and article from the Rajya Sabha list, without the vacant seat", () => {
    const rows = readMembers(wiki("rajya-sabha"));
    expect(rows.filter((r) => r.state === "Goa")).toEqual([{ state: "Goa", seat: null, article: "Sadanand Tanavade" }]);
    expect(rows.filter((r) => r.state === "Maharashtra")).toHaveLength(18);
  });
});

const lsSeat = (id: string, name: string, seat: string, o = {}) => ({
  tenure: { id: `t-${id}`, personId: id, positionId: `pos-${id}`, endDate: null, house: "lok-sabha", ...o },
  person: { id, name, photoUrl: null, stateCode: "GA", constituency: seat, dateOfBirth: null, lokSabhaTerms: [18] },
});
/** Members as the reader returns them: the fake database has no joins, so each Tenure carries its relations. */
const seed = (members: ReturnType<typeof lsSeat>[], extra: Record<string, unknown[]> = {}) => {
  fake.current = fakePrisma({
    person: members.map((m) => m.person), stateUT: [{ id: "ga", name: "Goa", code: "GA" }, { id: "mh", name: "Maharashtra", code: "MH" }], externalId: [], suppression: [],
    tenure: members.map((m) => ({ ...m.tenure, person: m.person, position: { institution: { slug: m.tenure.house } } })), ...extra,
  } as never);
};
const run = (items: PhotoList["items"], key = "lok-sabha") => runAdapter(commonsPhotos, {
  now: new Date("2026-12-29T00:00:00Z"), docs: [{ key, url: "https://en.wikipedia.org/wiki/X", contentType: "application/json", body: JSON.stringify({ items, open: [] } satisfies PhotoList) }],
});
const item = (article: string, seat: string | null, file: string | null = "A.jpg", state = "Goa") => ({ state, seat, article, qid: "Q1", file });
const photos = () => Object.fromEntries(fake.current.rows("person").map((p) => [p.id, p.photoUrl]));
const review = () => fake.current.rows("changeProposal").filter((p) => p.status === "NEEDS_REVIEW");

describe("commons-photos", () => {
  beforeEach(() => { http.get.mockReset(); });

  it("gives the photo to the member in that seat with that name, and notes the file page", async () => {
    seed([lsSeat("p1", "Shripad Yesso Naik", "North Goa")]);
    await run([item("Shripad Naik", "North Goa", "Shripad_Naik.jpg")]);
    expect(photos()).toEqual({ p1: FILE("Shripad_Naik.jpg") });
    expect(fake.current.rows("person")[0].fieldProvenance).toMatchObject({ photo: { url: "https://commons.wikimedia.org/wiki/File:Shripad_Naik.jpg" } });
  });

  it("never uses a name alone: the same name in another seat gets nothing", async () => {
    seed([lsSeat("p1", "Ajay Kumar", "South Goa")]);
    await run([item("Ajay Kumar", "North Goa")]);
    expect(photos()).toEqual({ p1: null });
    expect(review()).toEqual([]);
  });

  it("a relative with the same surname in the same seat waits for a human", async () => {
    seed([lsSeat("p1", "Vijay Naik", "North Goa")]);
    await run([item("Shripad Naik", "North Goa")]);
    expect(photos()).toEqual({ p1: null });
    expect(review()).toEqual([expect.objectContaining({ failedChecks: ["new_mapping"], entityId: "p1", after: { photoUrl: FILE("A.jpg") } })]);
  });

  it("matches a Rajya Sabha member by State and name; two members with that name get none", async () => {
    const rs = (id: string, name: string) => lsSeat(id, name, null as never, { house: "rajya-sabha" });
    seed([rs("p1", "Sadanand Tanavade"), rs("p2", "Ajay Kumar"), rs("p3", "Ajay Kumar")]);
    await run([item("Sadanand Tanavade", null), item("Ajay Kumar", null, "B.jpg"), item("Sadanand Tanavade", null, "C.jpg", "Maharashtra")], "rajya-sabha");
    expect(photos()).toEqual({ p1: FILE("A.jpg"), p2: null, p3: null });
  });

  it("in the Rajya Sabha, where the State is all we have, a name that only looks alike waits for a human", async () => {
    seed([lsSeat("p1", "Sanjay Kumar Singh", null as never, { house: "rajya-sabha" })]);
    await run([item("Sanjay Singh", null)], "rajya-sabha");
    expect(photos()).toEqual({ p1: null });
    expect(review()).toHaveLength(1);
  });

  it("proposes nothing for somebody who has another Wikidata id: that is another person", async () => {
    seed([lsSeat("p1", "Shripad Naik", "North Goa")], { externalId: [{ id: "e1", entityType: "person", entityId: "p1", system: "wikidata", value: "Q-other" }] });
    await run([item("Shripad Naik", "North Goa")]);
    expect(photos()).toEqual({ p1: null });
    expect(fake.current.rows("changeProposal")).toEqual([]);
  });

  it("matches a person by the Wikidata id on record", async () => {
    seed([lsSeat("p1", "Droupadi Murmu", "x", { endDate: new Date("2020-01-01") })], { externalId: [{ id: "e1", entityType: "person", entityId: "p1", system: "wikidata", value: "Q9" }] });
    await run([{ state: null, seat: null, article: null, qid: "Q9", file: "M.jpg" }], "wikidata-ids");
    expect(photos()).toEqual({ p1: FILE("M.jpg") });
  });

  it("leaves a photo on record, a hidden photo and a member without a file alone", async () => {
    const a = lsSeat("p1", "Shripad Naik", "North Goa"), b = lsSeat("p2", "Viriato Fernandes", "South Goa");
    a.person.photoUrl = "https://old" as never;
    seed([a, b], { suppression: [{ id: "s1", entityType: "Person", entityId: "p2", field: "photoUrl" }] });
    await run([item("Shripad Naik", "North Goa"), item("Viriato Fernandes", "South Goa")]);
    expect(photos()).toEqual({ p1: "https://old", p2: null });
    expect(fake.current.rows("changeProposal")).toEqual([]);
  });

  it("fetch reads only addresses robots.txt allows, follows a moved article and keeps the file name", async () => {
    seed([lsSeat("p1", "Shripad Naik", "North Goa")]);
    const got: string[] = [];
    const answer = (title: string, qid: string, img?: string) => ({ t: { value: title }, p: { value: `http://www.wikidata.org/entity/${qid}` }, ...(img ? { img: { value: `http://commons.wikimedia.org/wiki/Special:FilePath/${img}` } } : {}) });
    http.get.mockImplementation(async (url: string) => {
      got.push(url);
      const u = new URL(url), q = u.searchParams.get("query") ?? "";
      if (u.pathname.includes("18th_Lok_Sabha")) return { body: wiki("lok-sabha") };
      if (u.pathname.includes("Rajya_Sabha")) return { body: wiki("rajya-sabha") };
      if (u.pathname === "/wiki/Viriato_Fernandes") return { body: "#REDIRECT [[Captain Viriato Fernandes]]" };
      if (u.host === "en.wikipedia.org") throw Object.assign(new Error("404"), { httpStatus: 404 });
      return { body: JSON.stringify({ results: { bindings: [
        ...(q.includes('"Shripad Naik"@en') ? [answer("Shripad Naik", "Q1", "Shripad%20Naik.jpg")] : []),
        ...(q.includes('"Captain Viriato Fernandes"@en') ? [answer("Captain Viriato Fernandes", "Q2", "V.jpg")] : []),
      ] } }) };
    });
    const docs = await commonsPhotos.fetch();
    const items = docs.flatMap((d) => (JSON.parse(d.body) as PhotoList).items);
    expect(items).toContainEqual({ state: "Goa", seat: "North Goa", article: "Shripad Naik", qid: "Q1", file: "Shripad%20Naik.jpg" });
    expect(items).toContainEqual({ state: "Goa", seat: "South Goa", article: "Viriato Fernandes", qid: "Q2", file: "V.jpg" });
    expect(got.filter((u) => !/^https:\/\/(en\.wikipedia\.org\/wiki\/[^:]+\?action=raw$|query\.wikidata\.org\/sparql\?)/.test(u))).toEqual([]);
  });
});
