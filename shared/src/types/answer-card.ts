import type { Provenance } from "./provenance";

/** Questions Ask answers from stored Facts (Story 12.2, P10): one file per intent in backend/src/lib/answer/intents/. */
export const ASK_INTENTS = ["office_holder"] as const;
export type AskIntent = (typeof ASK_INTENTS)[number];

export type NodeKind = "person" | "office" | "institution";
export type AnswerBlock =
  | { type: "relation"; nodes: { id: string; label: string; kind: NodeKind }[];
      edges: { from: string; to: string; label: string; citationRef?: string }[] }
  | { type: "article"; ref: string; quote: string; highlight: string }
  | { type: "timeline"; events: { date: string; label: string; approximate?: boolean }[] }
  | { type: "stat"; value: string; unit: string; label: string }
  | { type: "compare"; unit: string; items: { label: string; value: number }[] }
  | HolderBlock;

/** Who holds an Office on the card's date (D24). `holders` is empty only when `vacant` is set. */
export type HolderBlock = {
  type: "holder";
  office: { id: string; title: string };
  holders: { name: string; slug: string; since: string; sinceApproximate: boolean; stale: boolean }[];
  vacant: { since: string; stale: boolean } | null;
  beta: boolean; // District Facts
};

export interface AnswerCitation { ref: string; label: string; text: string; source: string }

export interface AnswerCard {
  slug: string;
  question: string;
  shortAnswer: string;
  block: AnswerBlock;
  why: string;
  citations: AnswerCitation[];
  followUps: string[];
  /** Source and dates of each Fact shown (Story 12.2); absent on RAG cards and on cards stored before it. */
  sources?: Provenance[];
  provenance: { asOf: string; sources: string[]; neutralityChecked: true };
}

export interface NearestLink { ref: string; label: string; href: string }

export type AskResult =
  | { status: "answered"; card: AnswerCard }
  | { status: "no_sourced_answer"; question: string; nearest: NearestLink[] };

export interface AskRequest { question: string; on?: string }
