import { expect, it } from "vitest";
import { BASES, LINK_LABELS } from "@/data/hierarchy-links";
import { OFFICE_LINKS } from "@/data/office-links";

it("every line has a label, and every basis a quote and an official address", () => {
  for (const label of Object.values(LINK_LABELS)) expect(label.length).toBeGreaterThan(8);
  for (const s of Object.values(BASES)) {
    expect(s.quote.length, s.label).toBeGreaterThan(15);
    expect(new URL(s.url).protocol, s.label).toBe("https:");
    expect(new URL(s.url).hostname, s.label).toMatch(/\.(gov|nic)\.in$/);
  }
});

it("says the same as the Power board where both cite one Article for one office", () => {
  for (const [id, basis] of Object.entries(BASES)) {
    const board = OFFICE_LINKS.find((l) => l.from === "president" && l.to === id && l.kind === "appoints");
    if (board) expect(basis.quote, id).toBe(board.source.quote);
  }
});

it("a Union Territory's Chief Minister is not said to be appointed by a Governor", () => {
  for (const code of ["IN-DL", "IN-PY"] as const) expect(BASES[`chief-minister-${code}`].quote).toMatch(/by the President$/);
  expect(BASES["chief-minister-IN-JK"].quote).toMatch(/Lieutenant Governor$/);
});
