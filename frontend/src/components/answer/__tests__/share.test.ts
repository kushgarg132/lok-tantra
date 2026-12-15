import { describe, expect, it } from "vitest";
import type { AnswerCard } from "@/types/answer-card";
import { shareTarget } from "../answer-model";

const card = {
  slug: "who-appoints-1", question: "Who appoints the PM?", shortAnswer: "The President.", why: "w",
  block: { type: "stat", value: "1", unit: "u", label: "l" }, citations: [], followUps: [],
  provenance: { asOf: "2026-12-15", sources: [], neutralityChecked: true },
} as AnswerCard;

describe("shareTarget", () => {
  it("builds the permanent link, question title and short-answer text", () => {
    expect(shareTarget(card, "https://loktantra.in")).toEqual({
      url: "https://loktantra.in/a/who-appoints-1", title: "Who appoints the PM?", text: "The President.",
    });
  });
});
