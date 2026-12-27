import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PinLookupResult } from "@/types/people-search";
import { cleanPin, PinHelper, PinResults } from "../PinHelper";

const seat = (no: number, name: string, share: number) => ({ code: `PC-IN-BR-${no}`, name, kind: "PC" as const, share, parent: { code: "IN-BR", name: "Bihar" } });
const result: PinLookupResult = { pin: "800001", approximate: true, message: null, results: [seat(30, "Patna Sahib", 86), seat(20, "Nalanda", 14)],
  provenance: { source: { id: "s", publisher: "Department of Posts", url: "https://www.data.gov.in/x", licence: "GODL" }, sourceUpdated: null, lastChecked: "2026-12-26T00:00:00.000Z" } };
const html = (r: Partial<PinLookupResult> = {}) => renderToStaticMarkup(<PinResults state={{ status: "done", result: { ...result, ...r } }} />);

describe("PinHelper (Story 12.10)", () => {
  it("a labelled field tied to the status line; spaces and dashes are fine", () => {
    const h = renderToStaticMarkup(<PinHelper />);
    expect(h).toMatch(/<label for="([^"]+)"[^>]*>PIN code<\/label><input id="\1"/); expect(h).toContain('inputMode="numeric"'); expect(h).toContain('aria-describedby="pin-status"'); expect(h).toContain('id="pin-status" role="status"');
    expect(cleanPin(" 800 001")).toBe("800001"); expect(cleanPin("800-001")).toBe("800001");
  });
  it("candidates to pick from, called approximate, with the Source", () => {
    const h = html();
    expect(h).toContain("PIN code 800001, approximate"); expect(h).toContain('href="/place/PC-IN-BR-30"'); expect(h).toContain("Nalanda, Bihar"); expect(h).toContain("About 14% of the PIN area");
    expect(h).toContain("Department of Posts</a> (GODL)"); expect(h).toContain("A PIN code does not give the Assembly constituency yet");
  });
  it("one candidate is still a choice, without a share", () => { const h = html({ results: [seat(30, "Patna Sahib", 100)] }); expect(h).toContain("approximate"); expect(h).not.toContain("% of the PIN area"); });
  it("unknown, malformed and failed each say so", () => {
    expect(html({ results: [], provenance: null })).toContain("no constituency on record for PIN code 800001");
    expect(renderToStaticMarkup(<PinResults state={{ status: "malformed" }} />)).toContain("6 digits"); expect(renderToStaticMarkup(<PinResults state={{ status: "error" }} />)).toContain("Try again");
  });
});
