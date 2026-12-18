import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Sheet } from "../Sheet";
import { SIDE_PANEL_W } from "../sheet-model";

// Story 4.3, AC 1 and 4: one component, laid out by CSS: a right side panel from md, the drag handle below md only.
describe("Sheet layout (Story 4.3)", () => {
  it("is a 400 px right-docked panel from md, with the snap handle hidden there", () => {
    const html = renderToStaticMarkup(<Sheet open onClose={() => {}} label="Profile"><p>body</p></Sheet>);
    expect(html).toContain("md:right-0");
    expect(html).toContain(`md:w-[${SIDE_PANEL_W}px]`); // the graph's inset reads SIDE_PANEL_W: keep them equal
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*md:hidden/);
  });
});
