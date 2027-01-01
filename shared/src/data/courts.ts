import { CONSTITUTION_URL } from "@/data/constitution/source";

// Checked facts for the Courts page (redesign phase 5). Release gate: backend/src/lib/data/__tests__/institution-facts.test.ts.
// Benches are left out: no complete, dated official list was found, and lists disagree (Kolhapur opened in August 2025).

/** Where a fact comes from. `quote` is the source's own words; with `article` it is checked against constitution.json. */
export type Sourced = { label: string; quote?: string; article?: string; url: string };

const BNSS_URL = "https://prsindia.org/files/bills_acts/bills_parliament/2023/The%20Bharatiya%20Nagarik%20Suraksha%20Sanhita,%202023.pdf";
/** The criminal procedure law in force, from the Gazette of 25 December 2023. */
export const bnss = (section: string, quote: string): Sourced =>
  ({ label: `Bharatiya Nagarik Suraksha Sanhita 2023, section ${section}`, quote, url: BNSS_URL });
export const article = (number: string, quote: string): Sourced =>
  ({ label: `Article ${number}`, quote, article: number, url: CONSTITUTION_URL });

const STRENGTH: Sourced = {
  label: "Ministry of Law and Justice, reply in the Lok Sabha of 6 February 2026, figures as on 2 February 2026",
  url: "https://pib.gov.in/PressReleasePage.aspx?PRID=2224358",
};
/** Seats and areas: the reply above has only the number of posts. All 25 rows compared on 29 December 2026. */
export const COURT_AREAS: Sourced = { label: "Seats and areas: Wikipedia, High courts of India", url: "https://en.wikipedia.org/wiki/High_courts_of_India" };
/** 37 judges and the Chief Justice since May 2026 (34 posts before); the reply above is older. */
export const SUPREME_COURT = { strength: 38, source: {
  label: "News On AIR, 22 December 2026: the sanctioned strength was increased from 34 to 38 in May",
  url: "https://www.newsonair.gov.in/supreme-court-will-reach-its-full-sanctioned-strength-of-38-judges/",
} as Sourced };

/** States and Union Territories by their code. */
export const STATE_NAMES: Record<string, string> = {
  "IN-AN": "Andaman and Nicobar Islands", "IN-AP": "Andhra Pradesh", "IN-AR": "Arunachal Pradesh", "IN-AS": "Assam", "IN-BR": "Bihar",
  "IN-CG": "Chhattisgarh", "IN-CH": "Chandigarh", "IN-DH": "Dadra and Nagar Haveli and Daman and Diu", "IN-DL": "Delhi", "IN-GA": "Goa",
  "IN-GJ": "Gujarat", "IN-HP": "Himachal Pradesh", "IN-HR": "Haryana", "IN-JH": "Jharkhand", "IN-JK": "Jammu and Kashmir", "IN-KA": "Karnataka",
  "IN-KL": "Kerala", "IN-LA": "Ladakh", "IN-LD": "Lakshadweep", "IN-MH": "Maharashtra", "IN-ML": "Meghalaya", "IN-MN": "Manipur",
  "IN-MP": "Madhya Pradesh", "IN-MZ": "Mizoram", "IN-NL": "Nagaland", "IN-OD": "Odisha", "IN-PB": "Punjab", "IN-PY": "Puducherry",
  "IN-RJ": "Rajasthan", "IN-SK": "Sikkim", "IN-TN": "Tamil Nadu", "IN-TR": "Tripura", "IN-TS": "Telangana", "IN-UK": "Uttarakhand",
  "IN-UP": "Uttar Pradesh", "IN-WB": "West Bengal",
};

export type HighCourt = { key: string; name: string; seat: string; states: string[]; strength: number | null; source: Sourced };
const hc = (key: string, name: string, seat: string, states: string[], strength: number): HighCourt =>
  ({ key: `hc.${key}`, name: `${name} High Court`, seat, states, strength, source: STRENGTH });

/** `strength` is the number of judges' posts, not the number of judges serving. */
export const HIGH_COURTS: HighCourt[] = [
  hc("allahabad", "Allahabad", "Prayagraj", ["IN-UP"], 160),
  hc("andhra-pradesh", "Andhra Pradesh", "Amaravati", ["IN-AP"], 37),
  hc("bombay", "Bombay", "Mumbai", ["IN-MH", "IN-GA", "IN-DH"], 94),
  hc("calcutta", "Calcutta", "Kolkata", ["IN-WB", "IN-AN"], 72),
  hc("chhattisgarh", "Chhattisgarh", "Bilaspur", ["IN-CG"], 22),
  hc("delhi", "Delhi", "New Delhi", ["IN-DL"], 60),
  hc("gauhati", "Gauhati", "Guwahati", ["IN-AS", "IN-NL", "IN-MZ", "IN-AR"], 30),
  hc("gujarat", "Gujarat", "Ahmedabad", ["IN-GJ"], 52),
  hc("himachal-pradesh", "Himachal Pradesh", "Shimla", ["IN-HP"], 17),
  hc("jammu-kashmir-ladakh", "Jammu and Kashmir and Ladakh", "Srinagar and Jammu", ["IN-JK", "IN-LA"], 25),
  hc("jharkhand", "Jharkhand", "Ranchi", ["IN-JH"], 25),
  hc("karnataka", "Karnataka", "Bengaluru", ["IN-KA"], 62),
  hc("kerala", "Kerala", "Kochi", ["IN-KL", "IN-LD"], 47),
  hc("madhya-pradesh", "Madhya Pradesh", "Jabalpur", ["IN-MP"], 53),
  hc("madras", "Madras", "Chennai", ["IN-TN", "IN-PY"], 75),
  hc("manipur", "Manipur", "Imphal", ["IN-MN"], 5),
  hc("meghalaya", "Meghalaya", "Shillong", ["IN-ML"], 4),
  hc("orissa", "Orissa", "Cuttack", ["IN-OD"], 33),
  hc("patna", "Patna", "Patna", ["IN-BR"], 53),
  hc("punjab-haryana", "Punjab and Haryana", "Chandigarh", ["IN-CH", "IN-PB", "IN-HR"], 85),
  hc("rajasthan", "Rajasthan", "Jodhpur", ["IN-RJ"], 50),
  hc("sikkim", "Sikkim", "Gangtok", ["IN-SK"], 3),
  hc("telangana", "Telangana", "Hyderabad", ["IN-TS"], 42),
  hc("tripura", "Tripura", "Agartala", ["IN-TR"], 5),
  hc("uttarakhand", "Uttarakhand", "Nainital", ["IN-UK"], 11),
];

export type CourtStep = {
  id: "magistrate" | "sessions" | "civil" | "high" | "supreme";
  title: string; hears: string; appealTo: string | null; source: Sourced;
};
export const COURT_STEPS: CourtStep[] = [
  {
    id: "magistrate", title: "Judicial Magistrate",
    hears: "Criminal cases that can end in a shorter sentence. A first class Magistrate can give up to three years in prison.",
    appealTo: "The Court of Session",
    source: bnss("23(2)", "The Court of a Magistrate of the first class may pass a sentence of imprisonment for a term not exceeding three years"),
  },
  {
    id: "sessions", title: "Court of Session",
    hears: "Serious criminal cases, and appeals from Magistrates. A death sentence must be confirmed by the High Court.",
    appealTo: "The High Court",
    source: bnss("22(2)", "any sentence of death passed by any such Judge shall be subject to confirmation by the High Court"),
  },
  {
    id: "civil", title: "Civil courts",
    hears: "Disputes between people over things like property, money and contracts. A case starts in the lowest court able to try it.",
    appealTo: "The District Court or the High Court, depending on the State's law and the value of the case",
    // shortcut: section numbers only, no quote; India Code did not serve the text on 29 December 2026. Add one when it does.
    source: { label: "Code of Civil Procedure 1908, sections 9, 15 and 96", url: "https://www.indiacode.nic.in/handle/123456789/2191" },
  },
  {
    id: "high", title: "High Court",
    hears: "Appeals from the courts below it, and direct requests to protect a right. It supervises every court in its area.",
    appealTo: "The Supreme Court",
    source: article("227", "Every High Court shall have superintendence over all courts and tribunals throughout the territories in relation to which it exercises jurisdiction"),
  },
  {
    id: "supreme", title: "Supreme Court",
    hears: "Appeals from High Courts, and any other appeal it chooses to admit. Its rulings bind every other court.",
    appealTo: null,
    source: article("141", "The law declared by the Supreme Court shall be binding on all courts within the territory of India"),
  },
];

export type Writ = { name: string; meaning: string; use: string; source: Sourced };
const nios = (quote: string): Sourced =>
  ({ label: "National Institute of Open Schooling, Political Science, lesson 6", quote, url: "https://nios.ac.in/media/documents/srsec317newE/317EL6.pdf" });
/** The five writs named in Articles 32 and 226. */
export const WRITS: Writ[] = [
  {
    name: "Habeas corpus", meaning: "Bring the person to court", use: "When someone is held and the reason may not be lawful.",
    source: nios("It is an order by the court to the state to produce the person physically before it justify the confinement or release of the person"),
  },
  {
    name: "Mandamus", meaning: "Do your duty", use: "When a public authority is not doing what the law tells it to do.",
    source: nios("to perform its duty in case it is not doing it"),
  },
  {
    name: "Prohibition", meaning: "Stop this case", use: "When a lower court or tribunal is hearing a case it has no power to hear.",
    source: nios("to forbid a subordinate court or tribunal from proceeding with a case which is beyond its jurisdiction"),
  },
  {
    name: "Certiorari", meaning: "Cancel the order", use: "When a tribunal or authority had no power to make an order, or got the law plainly wrong.",
    source: {
      label: "Supreme Court of India, 2024 INSC 985, judgment of 13 December 2024", url: "https://api.sci.gov.in/supremecourt/2022/30738/30738_2022_16_1501_57984_Judgement_13-Dec-2024.pdf",
      quote: "a writ of certiorari lies against patently erroneous or without jurisdiction orders of tribunals or authorities",
    },
  },
  {
    name: "Quo warranto", meaning: "By what right", use: "When someone holds a public office they may not be entitled to.",
    source: nios("This writ is issued to restrain a person from acting in a public office to which he /she is not entitled"),
  },
];
