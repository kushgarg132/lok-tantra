import { describe, it, expect } from "vitest";
import { t } from "../i18n";
import en from "../../../messages/en.json";

describe("t", () => {
  it("returns the message", () => {
    expect(t("ask.placeholder")).toBe(en["ask.placeholder"]);
  });
  it("replaces vars", () => {
    expect(t("card.asOf", { date: "2026-12-15" })).toBe("as of 2026-12-15");
  });
  it("leaves missing vars in place", () => {
    expect(t("card.asOf", {})).toBe("as of {date}");
  });
});
