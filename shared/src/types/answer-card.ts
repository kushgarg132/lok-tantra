import type { GroupKind, GroupRow, GroupView } from "./views/group";
import type { PositionLayer, Provenance } from "./provenance";

/** Questions Ask answers from stored Facts (Story 12.2, P10): one file per intent in backend/src/lib/answer/intents/. */
export const ASK_INTENTS = ["my_reps", "group", "office_holder", "place", "person"] as const;
export type AskIntent = (typeof ASK_INTENTS)[number];

export type NodeKind = "person" | "office" | "institution";
export type AnswerBlock =
  | { type: "relation"; nodes: { id: string; label: string; kind: NodeKind }[];
      edges: { from: string; to: string; label: string; citationRef?: string }[] }
  | { type: "article"; ref: string; quote: string; highlight: string }
  | { type: "timeline"; events: { date: string; label: string; approximate?: boolean }[] }
  | { type: "stat"; value: string; unit: string; label: string }
  | { type: "compare"; unit: string; items: { label: string; value: number }[] }
  | HolderBlock
  | RecordBlock
  | TableBlock;

/** Who holds an Office on the card's date (D24). `holders` is empty only when `vacant` is set. */
export type HolderBlock = {
  type: "holder";
  office: { id: string; title: string };
  holders: { name: string; slug: string; since: string; sinceApproximate: boolean; stale: boolean }[];
  vacant: { since: string; stale: boolean } | null;
  beta: boolean; // District Facts
};

/** What is on record about a Person or a place (Story 12.3): dated rows, each linked to its page. */
export type RecordBlock = {
  type: "record";
  kind: "person" | "place";
  id: string; // Person id, or the place's P7 code
  title: string;
  href: string;
  /** `value` null: the label says it all (a Person's Office). `to` null: still so on the card's date. */
  rows: { label: string; value: string | null; href: string; from: string | null; fromApproximate: boolean; to: string | null; stale: boolean; beta?: boolean }[]; // beta: a District Office (Story 11.6)
  more: number; // rows left out
};

/** The first rows of a group (Story 12.8, CV-FR-15) in its default order; the rest is at `href`. No declared cases (P6). */
export type TableBlock = { type: "table"; kind: GroupKind; id: string; title: string; href: string; order: GroupView["order"]; rows: GroupRow[]; total: number };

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

/** What we lack for an unanswered question (Story 12.6): the Office when it is known, else the Layer its words name. */
export type Missing = { office: string | null; layer: PositionLayer | null };
/** Asking `question` (with `pick`, when set) answers this choice. */
export interface AskChoice { label: string; detail?: string; question: string; pick?: string }
export type DeclineReason = "opinion" | "prediction" | "judgement";

export type AskResult =
  | { status: "answered"; card: AnswerCard }
  | { status: "no_sourced_answer"; question: string; nearest: NearestLink[]; missing?: Missing }
  | { status: "choices"; question: string; options: AskChoice[] }
  | { status: "declined"; question: string; reason: DeclineReason; related: string[] }
  /** "Is X corrupt?": the affidavit declaration, null when we hold none. */
  | { status: "declared_cases"; question: string; person: { name: string; slug: string }; cases: { count: number; year: number; sourceUrl: string } | null };

export interface AskRequest { question: string; on?: string; pick?: string }
