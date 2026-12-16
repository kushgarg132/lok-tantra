import { describe, it, expect } from "vitest";
import { redactPII } from "../redact";

describe("redactPII", () => {
  it("masks email, phone, PAN, Aadhaar and address, keeps the other words", () => {
    const out = redactPII("Reach Asha at asha.k@example.com or +91 98765 43210. PAN ABCDE1234F, Aadhaar 1234 5678 9012.\nFlat 4, Gandhi Nagar, Jaipur 302001");
    for (const bad of ["asha.k@", "98765", "ABCDE1234F", "5678 9012", "Gandhi", "302001"]) expect(out).not.toContain(bad);
    expect(out).toContain("Reach Asha at");
    expect(out).toContain("[redacted]");
  });

  it("masks a dashed Aadhaar and the common phone groupings, but not a GUID segment", () => {
    for (const bad of ["1234-5678-9012", "987 654 3210", "98-7654-3210", "+91-98765-43210"]) expect(redactPII(`id ${bad} here`)).toBe("id [redacted] here");
    const guid = "Q1047-1234-5678-9012-d8952751d4cb";
    expect(redactPII(guid)).toBe(guid);
  });

  it("leaves a name, a case number and a date unchanged", () => {
    const clean = "Droupadi Murmu, W.P.(C) 1234/2020 decided on 2022-07-25";
    expect(redactPII(clean)).toBe(clean);
  });
});
