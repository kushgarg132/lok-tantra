import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ls from "@/data/ls-2024.json";
import { BONDS } from "@/data/electoral-bonds";
import { LS_HISTORY } from "@/data/ls-history";
import { seatDots } from "@/lib/elections/seat-dots";
import type { ElectionsView, LsSeatRow } from "@/types/views/elections";
import { Elections } from "../Elections";
import { SeatRows } from "../SeatFinder";

const { seats: _seats, ...rest } = ls;
const view: ElectionsView = {
  ls: rest, history: LS_HISTORY, bonds: BONDS,
  rs: { parties: [{ name: "Bharatiya Janata Party", seats: 117 }, { name: "Indian National Congress", seats: 30 }], total: 245, vacant: 1, asOf: "2026-12-28" },
  assemblies: [
    { code: "IN-AR", state: "Arunachal Pradesh", year: 2024, total: 60, parties: [{ name: "Bharatiya Janata Party", seats: 36 }, { name: "National People's Party", seats: 14 }], source: "https://www.eci.gov.in/ar.xlsx" },
    { code: "IN-GA", state: "Goa", year: 2022, total: 40, parties: [{ name: "Bharatiya Janata Party", seats: 40 }], source: null },
  ],
};
const page = (v: ElectionsView | null = view) => renderToStaticMarkup(<Elections view={v} />);
const words = (h: string) => h.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

describe("seatDots", () => {
  it("places every seat once inside the drawing, from left to right", () => {
    const dots = seatDots(543);
    expect(new Set(dots.map(([x, y]) => `${x},${y}`)).size).toBe(543);
    for (const [x, y] of dots) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(1000); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(520); }
    expect(dots[0][0]).toBeLessThan(500);
    expect(dots[542][0]).toBeGreaterThan(500);
  });
});

describe("the elections page", () => {
  it("draws the 2024 House and gives the same numbers as a table", () => {
    const h = page();
    const row = words(/<tr[^>]*data-party="BJP".*?<\/tr>/.exec(h)![0]);
    expect(row).toContain("Bharatiya Janata Party 240");
    expect(row).toContain("36.56%");
    expect((h.match(/data-party="/g) ?? []).length).toBe(rest.parties.length);
    const dots = Array.from(h.matchAll(/<path[^>]* d="([^"]+)"/g), (m) => m[1].split("M").length - 1);
    expect(dots.reduce((a, b) => a + b, 0)).toBe(543);
    expect(dots).toContain(240);
  });

  it("takes no colour from the data and uses no old colour name", () => {
    const h = page();
    expect(h).not.toMatch(/style="[^"]*(color|background|fill|stroke)/);
    expect(h).not.toMatch(/saffron|navy|chakra|slate-/);
  });

  it("gives the source and the date of each part", () => {
    const h = page();
    for (const url of [rest.source.url, BONDS.source, "https://www.eci.gov.in/ar.xlsx", LS_HISTORY[0].source]) expect(h).toContain(`href="${url}"`);
    expect(words(h)).toContain("Checked on 28 December 2026");
    expect(words(h)).toContain("12 April 2019 to 15 February 2024");
  });

  it("gives the seats their source, says the bond scheme was struck down, and prints no parent's name", () => {
    expect(page()).toContain("static.pib.gov.in/WriteReadData/userfiles/GE2024/files/basic-html/page25.html");
    expect(words(page())).toContain("struck the scheme down on 15 February 2024");
    const odd = ls.seats.flatMap((s) => [s.winner, s.runnerUp]).filter((n) => n && (/[SDW]\/O|son of|father/i.test(n) || /\.[a-z]/.test(n)));
    expect(odd).toEqual([]);
  });

  it("says what is not in a table", () => {
    const text = words(page());
    expect(text).toContain("1 seat is vacant");
    expect(text).toContain("97 seats are not listed here"); // 245 - 117 - 30 - 1: the gap of this test view
    expect(text).toContain("10 of the 60 seats are not in the report");
    expect(text).toContain("Not checked yet");
  });

  it("says so when the figures cannot be loaded, and keeps the seat search", () => {
    const text = words(page(null));
    expect(text).toContain("The election figures could not be loaded");
    expect(text).toContain("Find a seat");
  });
});

describe("SeatRows", () => {
  const mandya = ls.seats.find((s) => s.name === "Mandya") as LsSeatRow, surat = ls.seats.find((s) => s.name === "Surat") as LsSeatRow;
  const rows = (page: Parameters<typeof SeatRows>[0]["page"]) => words(renderToStaticMarkup(<SeatRows page={page} asked="x" onMore={() => {}} />));
  it("says who was elected in 2024, with the State and the margin", () => {
    const text = rows({ items: [mandya], total: 1 });
    for (const part of ["Mandya", "Karnataka", "Elected in 2024", "H.D. Kumaraswamy", "8,51,881", "2,84,620"]) expect(text).toContain(part);
  });
  it("says unopposed, nothing found, failed, and hides a hidden name", () => {
    expect(rows({ items: [surat], total: 1 })).toContain("Elected unopposed");
    expect(rows({ items: [], total: 0 })).toContain("No seat or winner matches");
    expect(rows("failed")).toContain("The results could not be loaded");
    const kept = words(renderToStaticMarkup(<SeatRows page={{ items: [mandya], total: 9 }} asked="x" more="failed" onMore={() => {}} />));
    expect(kept).toMatch(/Mandya.*The results could not be loaded/); // "Show more" failed: the rows stay
    const hidden = rows({ items: [{ ...mandya, winner: null }], total: 1 });
    expect(hidden).not.toContain("Kumaraswamy");
    expect(hidden).toContain("Name not shown");
  });
});
