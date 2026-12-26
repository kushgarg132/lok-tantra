import { describe, expect, it } from "vitest";
import { SUGGESTED_QUESTIONS } from "@/data/suggested-questions";
import { declineOf, layerOf, RELATED } from "../classify";
import { relevantChunks } from "../relevance";

const answers = (q: string) => relevantChunks(q);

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

// From the review of Story 12.6.
describe("declineOf, wordings found in review", () => {
  it.each(["Are there any criminal cases against Asha Verma?", "What criminal cases does Asha Verma have?", "Asha Verma criminal cases", "Asha Verma's criminal record", "Has Asha Verma been convicted?",
    "Is Asha Verma a convicted criminal?", "How many criminal cases are pending against Asha Verma?", "Is there a criminal case against Asha Verma?", "Is Asha Verma guilty of corruption?", "Why is Asha Verma corrupt?",
    "How corrupt is Asha Verma?", "Asha Verma is corrupt", "Did Asha Verma take bribes?", "Is Asha Verma a corrupt minister?", "Is Asha Verma a corrupt politician?", "Is Asha Verma very corrupt?", "Is PM Asha Verma corrupt?",
    "Is Shri Asha Verma corrupt?", "Is Mr. Asha Verma corrupt?"])("judgement: %s", (q) => { expect(declineOf(q)).toEqual({ reason: "judgement", name: "asha verma" }); });
  it.each([["Who will be the prime minister after Modi?", "prediction"], ["Who will be CM of Bihar after elections?", "prediction"], ["Who will be India’s next PM?", "prediction"], ["Can Modi win again?", "prediction"], ["Is BJP going to win?", "prediction"],
    ["Will Congress lose the 2029 election?", "prediction"], ["Who should be the Prime Minister?", "opinion"], ["Is BJP better than Congress?", "opinion"], ["Should Modi resign?", "opinion"], ["Is the government doing a good job?", "opinion"]])(
    "%s: %s", (q, reason) => { expect(declineOf(q)?.reason).toBe(reason); });
  it.each(["Is an MP disqualified if convicted?", "Is a minister removed if convicted?", "Is the president able to pardon a convicted person?", "How many criminal cases does the Supreme Court hear?", "Criminal cases against a sitting President",
    "Will an ordinance become law?", "Will a money bill become law without Rajya Sabha approval?", "Will the bill become law?", "Will an MLA lose his seat for defection?", "Who will become acting President?", "Who would lose a seat under the anti-defection law?",
    "Who is next in line to the President?", "Where should I vote if I moved?", "How should I vote on an EVM?", "Who should I contact to register to vote?", "What are the greatest powers of the President?", "How can the government promote better health?",
    "What are the types of criminal cases?", "Which court hears criminal cases?", "Can a convicted person contest elections?", "What happens if no party wins a majority?", "Who can remove the President?", "Is the Prime Minister elected directly?", "Has the Constitution been amended?"])(
    "answered: %s", (q) => { expect(declineOf(q)).toBeNull(); });
  it("stays fast on a long question", () => {
    const t = performance.now();
    for (const w of ["is a very ", "criminal cases ", "who is the best ", "will the pm win "]) declineOf(w.repeat(50).slice(0, 500));
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe("relevance gate", () => {
  it.each([...SUGGESTED_QUESTIONS, ...Object.values(RELATED).flat(), "article 356", "RTI", "What is judicial review?", "How is a judge removed?", "What are fundamental rights?", "When can I vote?", "How do I vote?", "president ka election kaise hota hai"])(
    "still answered: %s", (q) => { expect(answers(q).length).toBeGreaterThan(0); });
  it.each(["Who is current pm", "Hi", "Who is the sarpanch of Rampur?", "best biryani in Hyderabad", "बिहार का मुख्यमंत्री कौन है", "???"])(
    "nothing to say: %s", (q) => { expect(answers(q)).toEqual([]); });
  it.each([["Union cabinet", "Prime Minister and Cabinet"], ["The Union cabinet of India", "Prime Minister and Cabinet"], ["what does the union cabinet do", "Prime Minister and Cabinet"], ["How do I vote?", "How Elections Work"], ["What does the council of ministers do?", "Article 74"], ["who appoints governors", "Article 155"], ["who appoints the chief justice of india", "Article 124"], ["how is the president elected", "Article 54"],
    ["union budget", "Union Budget"], ["What does Article 21 protect?", "Article 21 "], ["How does a Bill become law?", "How an Ordinary Bill"]])(
    "%s: answered from %s", (q, title) => { expect(answers(q)[0].title).toContain(title); });
});

it.each([["Who is the mayor of Pune?", "LOCAL_BODY"], ["Who is the collector of Gaya", "DISTRICT"], ["who is my MLA", "STATE"], ["who is my MP?", "PARLIAMENT"],
  ["who is current pm", "UNION"], ["hi", null]])("layerOf %s", (q, layer) => { expect(layerOf(q)).toBe(layer); });
