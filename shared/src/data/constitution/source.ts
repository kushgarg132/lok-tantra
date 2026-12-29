/** The Constitution of India, Ministry of Law and Justice, as on 10 September 2026: with every amendment up to the 106th. */
export const CONSTITUTION_URL = "https://www.legislative.gov.in/static/uploads/2025/07/95ef471035ee0b5e4e5b1cac3d3584c1.pdf";

export const PREAMBLE = `WE, THE PEOPLE OF INDIA, having solemnly resolved to constitute India into a SOVEREIGN SOCIALIST SECULAR DEMOCRATIC REPUBLIC and to secure to all its citizens:
JUSTICE, social, economic and political;
LIBERTY of thought, expression, belief, faith and worship;
EQUALITY of status and of opportunity;
and to promote among them all
FRATERNITY assuring the dignity of the individual and the unity and integrity of the Nation;
IN OUR CONSTITUENT ASSEMBLY this twenty-sixth day of November, 1949, do HEREBY ADOPT, ENACT AND GIVE TO OURSELVES THIS CONSTITUTION.`;

/** The Constitution (One Hundred and Seventh Amendment) Act, 2026, in the Gazette of India of 12 December 2026. The edition above is older. */
export const AMENDMENT_107_URL = "https://egazette.gov.in/WriteReadData/2026/278682.pdf";

/** What stands above an Article whose printed words are not, or not all, the law today. `kind` picks the first words (messages: constitution.note.*). */
export interface TextNote { kind: "court" | "ended" | "changed" | "waiting"; text: string }

const NJAC = "The words about the National Judicial Appointments Commission are not in force. The Supreme Court struck down the 99th Amendment on 16 October 2015, but the official edition still prints it.";
const COOPERATIVES = "In 2021 the Supreme Court held that this Part applies only to co-operative societies that work in more than one State and to those in Union territories.";
const WOMEN = "The seats for women take effect after the first delimitation held under the 107th Amendment (Article 334A).";
const all = (kind: TextNote["kind"], text: string, numbers: string[]) => Object.fromEntries(numbers.map((n) => [n, { kind, text }]));

/**
 * From the edition's own footnotes, from the 107th Amendment Act, and from three judgments: Part IXB (20 July 2021), Articles 323A
 * and 323B (L. Chandra Kumar, 1997) and those the footnotes only date (31C, 368, 371D).
 */
export const TEXT_NOTES: Record<string, TextNote> = {
  ...all("court", NJAC, ["124", "124A", "124B", "124C", "127", "128", "217", "222", "224", "224A", "231"]),
  ...all("court", COOPERATIVES, ["ZH", "ZI", "ZJ", "ZK", "ZL", "ZM", "ZN", "ZO", "ZP", "ZQ", "ZR", "ZS", "ZT"].map((s) => `243${s}`)),
  ...all("waiting", WOMEN, ["239AA", "330A", "332A"]),
  "31C": { kind: "court", text: "The Supreme Court struck down its last words in 1973, and in 1980 the wording by which the 42nd Amendment had widened it." },
  "54": { kind: "changed", text: "The Explanation now also counts Jammu and Kashmir, with Delhi and Puducherry, as a State for the election of the President." },
  "55": { kind: "changed", text: "The population figures of the 1971 census are now used until the year 2051, not until the first census after 2026." },
  "81": { kind: "changed", text: "The Lok Sabha may now have up to 815 members from the States and 35 from the Union territories. The limits printed below, 530 and 20, are the old ones. The census dates in clause (3) changed too." },
  "82": { kind: "changed", text: "The seats of each State now follow the new Article 334A, and need not be readjusted again until the year 2051." },
  "170": { kind: "changed", text: "An Assembly may now have up to 650 members. The limit printed below, 500, is the old one. The seats now follow the new Article 334A, and need not be readjusted again until the year 2051." },
  "323A": { kind: "court", text: "Clause (2)(d) cannot shut out the High Courts or the Supreme Court. The Supreme Court struck it down to that extent in 1997 (L. Chandra Kumar v. Union of India)." },
  "323B": { kind: "court", text: "Clause (3)(d) cannot shut out the High Courts or the Supreme Court. The Supreme Court struck it down to that extent in 1997 (L. Chandra Kumar v. Union of India)." },
  "330": { kind: "changed", text: "Seats for the Scheduled Castes and Scheduled Tribes are now worked out from the latest census figures published before the change, until the year 2051." },
  "332": { kind: "changed", text: "The special rules of clauses (3A) and (3B) now last until the readjustment of seats after the year 2051." },
  "334A": { kind: "changed", text: "The whole Article was replaced. Seats for women now take effect after the first delimitation held under the 107th Amendment, without waiting for a new census. That delimitation must raise the seats of every State and Union territory by 50 per cent." },
  "368": { kind: "court", text: "Clauses (4) and (5) are not in force. The Supreme Court struck them down in 1980 (Minerva Mills v. Union of India)." },
  "370": { kind: "ended", text: "The President declared that from 6 August 2019 all its clauses cease to operate (C.O. 273). One sentence stands in their place: all provisions of this Constitution, as amended from time to time, apply to Jammu and Kashmir without modifications or exceptions. The Supreme Court upheld this in December 2023." },
  "371D": { kind: "court", text: "Clause (5) and its proviso are not in force. The Supreme Court struck them down in 1986 (P. Sambamurthy v. State of Andhra Pradesh)." },
};
