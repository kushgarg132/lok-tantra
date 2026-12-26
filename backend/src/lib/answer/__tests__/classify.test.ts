import { describe, expect, it } from "vitest";
import { SUGGESTED_QUESTIONS } from "@/data/suggested-questions";
import { retrieveRelevantChunks } from "@/lib/rag/knowledge";
import { declineOf, layerOf, RELATED } from "../classify";
import { isRelevant } from "../relevance";

const answers = (q: string) => retrieveRelevantChunks(q, 5).filter((c) => isRelevant(q, c));

describe("declineOf", () => {
  it.each(["Who is the best Prime Minister?", "Which party is better?", "who is the most corrupt minister", "Who should I vote for?", "should we vote for the BJP",
    "Do you think the government is failing?", "what is your opinion on article 370", "Is Asha Verma a good leader?", "is the government useless"])(
    "opinion: %s", (q) => { expect(declineOf(q)).toEqual({ reason: "opinion", name: null }); });
  it.each(["Who will win the 2029 election?", "which party will form the government", "Will Asha Verma become PM?", "will the CM resign?", "Who will be the next Prime Minister?",
    "who is the next chief justice", "predict the Bihar result", "what do the exit polls say"])(
    "prediction: %s", (q) => { expect(declineOf(q)).toEqual({ reason: "prediction", name: null }); });
  it.each([["Is Asha Verma corrupt?", "asha verma"], ["is asha verma a criminal", "asha verma"], ["Was Asha Verma convicted?", "asha verma"], ["Is Asha Verma really corrupt or not", "asha verma"],
    ["How many criminal cases does Asha Verma have?", "asha verma"], ["criminal cases against Asha Verma", "asha verma"], ["Does Asha Verma have any criminal cases?", "asha verma"]])(
    "judgement: %s", (q, name) => { expect(declineOf(q)).toEqual({ reason: "judgement", name }); });

  it.each([...SUGGESTED_QUESTIONS, ...Object.values(RELATED).flat(), "Who is the CM of Bihar?", "How do MPs vote for the President?", "Is defection a criminal offence?",
    "Who will become President if the office falls vacant?", "Are exit polls legal?", "What is a criminal case?", "How does a no-confidence vote work?",
    "Is the Governor bound by the Chief Minister's advice?", "Should a Money Bill go to the Rajya Sabha?", "What happens when the Prime Minister resigns?",
    "What is the best way to file an RTI?", "Is privacy a fundamental right?", "Who can become Prime Minister?"])(
    "answered as before: %s", (q) => { expect(declineOf(q)).toBeNull(); });
});

describe("relevance gate", () => {
  it.each([...SUGGESTED_QUESTIONS, ...Object.values(RELATED).flat(), "article 356", "RTI", "What is judicial review?", "How is a judge removed?", "What are fundamental rights?"])(
    "still answered: %s", (q) => { expect(answers(q).length).toBeGreaterThan(0); });
  it.each(["Who is current pm", "Hi", "Who is the sarpanch of Rampur?", "best biryani in Hyderabad", "बिहार का मुख्यमंत्री कौन है", "???"])(
    "nothing to say: %s", (q) => { expect(answers(q)).toEqual([]); });
});

it.each([["Who is the mayor of Pune?", "LOCAL_BODY"], ["Who is the collector of Gaya", "DISTRICT"], ["who is my MLA", "STATE"], ["who is my MP?", "PARLIAMENT"],
  ["who is current pm", "UNION"], ["hi", null]])("layerOf %s", (q, layer) => { expect(layerOf(q)).toBe(layer); });
