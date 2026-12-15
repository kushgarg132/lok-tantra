export type NodeKind = "person" | "office" | "institution";
export type AnswerBlock =
  | { type: "relation"; nodes: { id: string; label: string; kind: NodeKind }[];
      edges: { from: string; to: string; label: string; citationRef?: string }[] }
  | { type: "article"; ref: string; quote: string; highlight: string }
  | { type: "timeline"; events: { date: string; label: string; approximate?: boolean }[] }
  | { type: "stat"; value: string; unit: string; label: string }
  | { type: "compare"; unit: string; items: { label: string; value: number }[] };

export interface AnswerCitation { ref: string; label: string; text: string; source: string }

export interface AnswerCard {
  slug: string;
  question: string;
  shortAnswer: string;
  block: AnswerBlock;
  why: string;
  citations: AnswerCitation[];
  followUps: string[];
  provenance: { asOf: string; sources: string[]; neutralityChecked: true };
}

export interface NearestLink { ref: string; label: string; href: string }

export type AskResult =
  | { status: "answered"; card: AnswerCard }
  | { status: "no_sourced_answer"; question: string; nearest: NearestLink[] };

export interface AskRequest { question: string; on?: string }
