import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AreaCard, AreaView } from "@/types/views/area";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/server", async (real) => ({ ...(await real<object>()), apiGetSoon: get }));
vi.mock("next/form", () => ({ default: ({ children, action, ...rest }: { children: React.ReactNode; action: string }) => <form action={action} {...rest}>{children}</form> }));
import { Area, parseArea } from "../Area";

const card = (role: AreaCard["role"], over: Partial<AreaCard> = {}): AreaCard => ({ role, title: `Title ${role}`, status: "unknown", name: null, slug: null, party: null, photo: null, since: null, sourceUrl: null, ...over });
const states = [{ code: "IN-KL", name: "Kerala" }];
const none: AreaView = { states, choices: [], partial: false, place: null, cards: [] };
const one: AreaView = { ...none, place: { code: "PC-IN-KL-20", name: "Thiruvananthapuram", state: "Kerala", stateCode: "IN-KL" }, cards: [
  card("mp", { status: "held", name: "Shashi Tharoor", slug: "x-tharoor", party: "Indian National Congress", since: "2024-06-04", sourceUrl: "https://sansad.in/ls" }),
  card("mla", { status: "unpublished" }), card("cm", { status: "vacant" }), card("governor"),
] };
const page = async (search: Record<string, string | string[]> = {}, view: AreaView | null = none) => { get.mockResolvedValue(view); return renderToStaticMarkup(await Area({ action: "/representatives", search })); };
const words = (h: string) => h.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
beforeEach(() => { get.mockReset(); });

describe("parseArea", () => {
  it.each([[{ pin: " 695 001" }, "?pin=695001", null], [{ pin: "695-001" }, "?pin=695001", null], [{ pin: "69" }, "", "area.pinBad"], [{ pin: "012345" }, "", "area.pinBad"],
    [{ pin: "695001", pc: "PC-IN-KL-20" }, "?pin=695001&pc=PC-IN-KL-20", null], [{ pin: "69", pc: "PC-IN-KL-20" }, "", "area.pinBad"],
    [{ pc: "PC-IN-KL-20" }, "?pc=PC-IN-KL-20", null], [{ pc: "<x>" }, "", null], [{ state: "IN-KL" }, "?state=IN-KL", null], [{ q: " Tharoor " }, "?q=Tharoor", null], [{ pin: "", q: "" }, "", null], [{ q: ["a", "b"] }, "?q=a", null]])(
    "%j asks %s", (search, query, bad) => expect(parseArea(search)).toMatchObject({ query, bad }));
});

describe("Your area", () => {
  it("asks for a PIN code first, and works as a plain form", async () => {
    const h = await page();
    expect(get).toHaveBeenCalledWith("/api/views/area", expect.anything());
    expect(h).toMatch(/<form[^>]*action="\/representatives"[^>]*>.*?name="pin"/);
    expect(h).toContain('href="/representatives?state=IN-KL"');
    expect(h).not.toMatch(/saffron|navy|chakra|slate-/);
  });
  it("shows four cards for one constituency, and what is not known in words", async () => {
    const h = await page({ pin: "695001" }, one), text = words(h);
    expect(get).toHaveBeenCalledWith("/api/views/area?pin=695001", expect.anything());
    expect((h.match(/<article/g) ?? []).length).toBe(4);
    for (const s of ["Thiruvananthapuram", "Shashi Tharoor", "Indian National Congress", "Since 4 June 2024", "Not published yet", "Vacant", "Not on our record"]) expect(text).toContain(s);
    expect(h).toContain('href="https://sansad.in/ls"');
    expect(h).not.toContain("/p/x-tharoor"); // before launch there is no such page
  });
  it("says a town's head counts only inside the town", async () => {
    const text = words(await page({ pin: "307026" }, { ...one, cards: [...one.cards, card("local", { title: "Chairperson, Abu Road Nagar Palika", status: "held", name: "Bhavna Agarwal" })] }));
    expect(text).toMatch(/Chairperson, Abu Road Nagar Palika\s+If you live inside the town limits\.\s.*Bhavna Agarwal/);
    expect(words(await page({ pin: "695001" }, one))).not.toContain("town limits");
  });
  it("lists the choices as links that keep the address", async () => {
    const h = await page({ pin: "110001" }, { ...none, choices: [{ code: "PC-IN-DL-4", name: "New Delhi", state: "Delhi", mp: "Bansuri Swaraj", vacant: false }, { code: "PC-IN-DL-3", name: "East Delhi", state: "Delhi", mp: null, vacant: true }] });
    expect(h).toContain('href="/representatives?pin=110001&amp;pc=PC-IN-DL-4"');
    expect(words(h)).toContain("more than one constituency");
    expect(h).not.toContain("<article");
    expect(words(h)).toContain("Delhi · Vacant");
    const [first] = [{ code: "PC-IN-DL-4", name: "New Delhi", state: "Delhi", mp: null, vacant: false }];
    expect(words(await page({ pin: "110001" }, { ...none, partial: true, choices: [first] }))).toContain("also in a constituency we cannot show");
  });
  it("says so when it cannot load, also before a question", async () => expect(words(await page({}, null))).toContain("could not look that up"));
  it("says so when nothing matches, when the PIN is wrong and when the lookup fails", async () => {
    expect(words(await page({ pin: "999999" }))).toContain("No constituency on our record for PIN code 999999");
    expect(words(await page({ q: "zzz" }))).toContain('No constituency or member matches "zzz"');
    const bad = await page({ pin: "12" });
    expect(words(bad)).toContain("A PIN code has six digits");
    expect(bad).toMatch(/name="pin"[^>]*aria-invalid="true"|aria-invalid="true"[^>]*name="pin"/);
    expect(words(await page({ pin: "695001" }, null))).toContain("could not look that up");
  });
});
