import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Story 12.1: ranking in SQL, against a throwaway Postgres with the migrations applied:
// SEARCH_TEST_DATABASE_URL=postgresql://…/loktantra_search_test npm test -w backend
const url = process.env.SEARCH_TEST_DATABASE_URL;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("SEARCH_TEST_DATABASE_URL must name a database ending in _test");

const P = "it-s-";
const PEOPLE: [string, string, [string, string][]][] = [
  ["modi", "Narendra Modi", [["नरेन्द्र मोदी", "hi"]]],
  ["tomar", "Narendra Singh Tomar", []],
  ["ram", "Modi Ram", []],
  ["adhir", "Adhir Ranjan Chowdhury", [["अधीर रंजन चौधरी", "hi"]]],
  ["rahul", "Rāhul Gāndhī", []],
  ["nadda", "J.P. Nadda", [["Jagat Prakash Nadda", "en"]]],
  ["lakshmi", "Lakshmi Narayan", []],
  ["hidden", "Narendra Hidden", []],
];

describe.skipIf(!url)("Person and place search against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, ns: typeof import("../name-search");
  const names = async (q: string) => (await ns.searchPeople(q, 10, 0)).results.map((r) => r.name);

  const clean = async () => {
    await prisma.suppression.deleteMany({ where: { entityId: { startsWith: P } } });
    await prisma.jurisdictionAlias.deleteMany({ where: { jurisdictionId: { startsWith: P } } });
    await prisma.jurisdiction.deleteMany({ where: { id: { startsWith: P }, parentId: { startsWith: P } } });
    await prisma.jurisdiction.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.person.deleteMany({ where: { id: { startsWith: P } } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    ns = await import("../name-search");
    await clean();
    for (const [id, name, aliases] of PEOPLE) {
      await prisma.person.create({ data: { id: P + id, name, aliases: { create: aliases.map(([n, lang]) => ({ name: n, lang, script: lang === "hi" ? "Deva" : "Latn" })) } } });
    }
    await prisma.suppression.create({ data: { entityType: "Person", entityId: `${P}hidden`, field: "*", reason: "test", createdBy: "it" } });
    const india = await prisma.jurisdiction.upsert({ where: { code: "IN" }, update: {}, create: { kind: "INDIA", code: "IN", name: "India" } });
    const j = (id: string, kind: string, code: string, name: string, parentId: string, extra = {}) =>
      prisma.jurisdiction.create({ data: { id: P + id, kind, code, name, parentId, ...extra } });
    await j("rj", "STATE", "IT-RJ", "Rajasthan", india.id);
    await prisma.jurisdictionAlias.create({ data: { jurisdictionId: `${P}rj`, name: "राजस्थान", lang: "hi", script: "Deva" } });
    await j("gn", "PC", "PC-IT-RJ-1", "Ganganagar", `${P}rj`);
    await j("rn", "PC", "PC-IT-RJ-2", "Rajasthan Nagar", `${P}rj`);
    await j("old", "PC", "PC-IT-RJ-99", "Rajasthan Old", `${P}rj`, { validTo: new Date("2008-01-01") });
  });
  afterAll(async () => { if (prisma) { await clean(); await prisma.$disconnect(); } });

  it("ranks exact, then prefix, then any-order words, then substring; hidden people never appear", async () => {
    expect(await names("narendra modi")).toEqual(["Narendra Modi"]);
    expect(await names("modi")).toEqual(["Modi Ram", "Narendra Modi"]);
    expect(await names("narendra")).toEqual(["Narendra Modi", "Narendra Singh Tomar"]);
    expect(await names("modi narendra")).toEqual(["Narendra Modi"]);
    expect(await names("hidden")).toEqual([]);
  });

  it("Hindi and English spellings, accents and initials", async () => {
    expect((await ns.searchPeople("नरेन्द्र", 10, 0)).results).toEqual([expect.objectContaining({ name: "Narendra Modi", matched: "नरेन्द्र मोदी", slug: `${P}modi-narendra-modi` })]);
    expect(await names("चौधरी")).toEqual(["Adhir Ranjan Chowdhury"]);
    expect(await names("rahul gandhi")).toEqual(["Rāhul Gāndhī"]);
    expect(await names("jp nadda")).toEqual(["J.P. Nadda"]);
    expect((await ns.searchPeople("jagat", 10, 0)).results[0]).toMatchObject({ name: "J.P. Nadda", matched: "Jagat Prakash Nadda" });
  });

  it("the stored columns hold what foldName() and skeleton() compute", async () => {
    const odd = ["J.P. O’Brien", "Ramananda- Tirtha", "Ṛṣi  (Zakir) Waqf/Xavier", "ज़ाकिर हुसैन", "A_b%c\\d", "N.S.V. Chitthan"];
    await prisma.person.createMany({ data: odd.map((name, i) => ({ id: `${P}odd-${i}`, name })) });
    const rows = await prisma.$queryRaw`SELECT name, "nameFold" AS f, "nameSkeleton" AS s FROM "Person" ORDER BY md5(id) LIMIT 5000`;
    const odds = await prisma.$queryRaw`SELECT name, "nameFold" AS f, "nameSkeleton" AS s FROM "Person" WHERE id LIKE ${`${P}odd-%`}`;
    expect(odds).toHaveLength(odd.length);
    for (const r of [...odds, ...rows]) expect(r).toEqual({ name: r.name, f: ns.foldName(r.name), s: ns.skeleton(ns.foldName(r.name)) });
    await prisma.person.deleteMany({ where: { id: { startsWith: `${P}odd-` } } });
  });

  it("transliteration variants", async () => {
    expect(await names("Narender Modi")).toEqual(["Narendra Modi"]);
    expect(await names("chaudhary")).toEqual(["Adhir Ranjan Chowdhury"]);
    expect(await names("laxmi")).toEqual(["Lakshmi Narayan"]);
  });

  it("pages with a total; SQL wildcards in a query match nothing special", async () => {
    expect(await ns.searchPeople("narendra", 1, 1)).toMatchObject({ total: 2, results: [{ name: "Narendra Singh Tomar" }] });
    expect((await ns.searchPeople("%_%", 10, 0)).total).toBe(0);
  });

  it("places: by name (State first), Hindi alias, code; closed places left out", async () => {
    const places = async (q: string) => (await ns.lookupPlaces(q, 10, 0)).results.map((r) => r.code);
    expect(await places("rajasthan")).toEqual(["IT-RJ", "PC-IT-RJ-2"]);
    expect((await ns.lookupPlaces("राजस्थान", 10, 0)).results).toEqual([{ code: "IT-RJ", name: "Rajasthan", kind: "STATE", matched: "राजस्थान", parent: { code: "IN", name: "India" } }]);
    expect(await places("pc-it-rj-1")).toEqual(["PC-IT-RJ-1"]);
    expect((await ns.lookupPlaces("ganga", 10, 0)).results[0]).toMatchObject({ code: "PC-IT-RJ-1", matched: null, parent: { code: "IT-RJ" } });
  });
});
