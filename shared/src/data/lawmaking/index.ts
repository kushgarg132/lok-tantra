// ─── Types ────────────────────────────────────────────────────────────────────

export type BillType = "ordinary" | "money" | "constitutional" | "private-member";
export type Controversy = "low" | "medium" | "high";

export interface BillScenario {
  id: string;
  title: string;
  shortTitle: string;
  type: BillType;
  ministry: string;
  description: string;
  constitutionalBasis: string[];
  controversy: Controversy;
  govSeats: number;      // made up for the exercise
  totalSeats: number;    // always 543 (Lok Sabha)
  threshold: number;     // seats needed to pass (272 ordinary, 362 constitutional)
  startingScores: { constitutional: number; political: number; public: number };
}

// ─── Bill Scenarios ────────────────────────────────────────────────────────────

export const BILL_SCENARIOS: BillScenario[] = [
  {
    id: "data-protection",
    title: "Digital Personal Data Protection Bill, 2024",
    shortTitle: "Data Protection Bill",
    type: "ordinary",
    ministry: "Ministry of Electronics & IT",
    description:
      "Creates a framework for processing digital personal data in India — establishing a Data Protection Board, rights of data principals, and obligations on data fiduciaries.",
    constitutionalBasis: [
      "Art. 21 — Right to Privacy (Puttaswamy judgment)",
      "Art. 19(1)(g) — Freedom of trade",
      "Entry 97, List I — Parliament's residuary power",
    ],
    controversy: "medium",
    govSeats: 302,
    totalSeats: 543,
    threshold: 272,
    startingScores: { constitutional: 72, political: 68, public: 55 },
  },
  {
    id: "ucc",
    title: "Uniform Civil Code Bill, 2025",
    shortTitle: "UCC Bill",
    type: "ordinary",
    ministry: "Ministry of Law & Justice",
    description:
      "Implements Art. 44 (DPSP) to provide uniform personal laws for marriage, divorce, inheritance, and adoption for all citizens irrespective of religion.",
    constitutionalBasis: [
      "Art. 44 — DPSP: Uniform Civil Code",
      "Art. 14 — Right to Equality",
      "Art. 25–28 — Freedom of Religion",
      "Entry 5, List III — Marriage and divorce (Concurrent List)",
    ],
    controversy: "high",
    govSeats: 264,
    totalSeats: 543,
    threshold: 272,
    startingScores: { constitutional: 60, political: 45, public: 48 },
  },
  {
    id: "finance",
    title: "Finance Bill, 2025",
    shortTitle: "Finance Bill",
    type: "money",
    ministry: "Ministry of Finance",
    description:
      "Implements the Union Budget — levying new taxes, amending the Income Tax Act and GST provisions, and authorising expenditure for fiscal year 2025-26.",
    constitutionalBasis: [
      "Art. 110 — Money Bill definition",
      "Art. 109 — Rajya Sabha cannot reject money bills",
      "Art. 265 — No tax without authority of law",
      "Art. 112 — Annual Financial Statement",
    ],
    controversy: "low",
    govSeats: 302,
    totalSeats: 543,
    threshold: 272,
    startingScores: { constitutional: 85, political: 72, public: 60 },
  },
];

// ─── Constitutional Amendment Scenarios ───────────────────────────────────────

export interface AmendmentScenario {
  id: string;
  articleToAmend: string;
  title: string;
  description: string;
  amendmentType: "simple" | "special" | "special-plus-states";
  isBasicStructure: boolean;
  govSeatsLS: number;  // Lok Sabha seats
  govSeatsRS: number;  // Rajya Sabha seats
  totalLS: number;
  totalRS: number;
  states: number;      // states that need to ratify
}

export const AMENDMENT_SCENARIOS: AmendmentScenario[] = [
  {
    id: "art-368-itself",
    title: "Strengthen the CAG's Independence",
    articleToAmend: "Article 148 — Comptroller & Auditor General",
    description: "Amend Art. 148 to give the CAG constitutional tenure protection and bar post-retirement appointments in any government body. Does NOT touch basic structure.",
    amendmentType: "special",
    isBasicStructure: false,
    govSeatsLS: 302, totalLS: 543,
    govSeatsRS: 112, totalRS: 245,
    states: 0,
  },
  {
    id: "concurrent-list",
    title: "Add 'Agriculture' to Concurrent List",
    articleToAmend: "7th Schedule — Legislative Lists",
    description: "Move agriculture from State List (Entry 14, List II) to the Concurrent List, allowing Parliament to legislate directly on farm laws. Changes federal balance — requires state ratification.",
    amendmentType: "special-plus-states",
    isBasicStructure: false,
    govSeatsLS: 302, totalLS: 543,
    govSeatsRS: 112, totalRS: 245,
    states: 28,
  },
  {
    id: "fundamental-rights",
    title: "Restrict Right to Property (Art. 300A)",
    articleToAmend: "Article 300A — Right to Property",
    description: "Amend Art. 300A to allow easier land acquisition for infrastructure by removing judicial review of compensation. Opposition argues this violates basic structure by impairing Art. 14.",
    amendmentType: "special",
    isBasicStructure: true, // will trigger basic structure challenge
    govSeatsLS: 302, totalLS: 543,
    govSeatsRS: 112, totalRS: 245,
    states: 0,
  },
];
