import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Sheet } from "../Sheet";

describe("Sheet", () => {
  it("docked and open, it is in the first HTML: a named, non-modal dialog with Close, footer and body", () => {
    const html = renderToStaticMarkup(<Sheet docked open onClose={() => {}} label="President" footer={<b>foot</b>}><p>body</p></Sheet>);
    expect(html).toMatch(/role="dialog"[^>]*aria-modal="false"[^>]*aria-label="President"/);
    expect(html).toContain('aria-label="Close President"');
    expect(html).toContain("<p>body</p>");
    expect(html).toContain("foot");
  });
  it("closed, it renders nothing", () => expect(renderToStaticMarkup(<Sheet docked open={false} onClose={() => {}} label="x">y</Sheet>)).toBe(""));
});
