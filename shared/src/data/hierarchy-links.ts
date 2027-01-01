import { CONSTITUTION_URL } from "@/data/constitution/source";
import { LADDERS } from "./administration";
import type { Source } from "./office-links";

// What each line of the hierarchy chart means, and the text it rests on (redesign phase 4a). Most of these people are not
// each other's boss, so every line says what it is. Release gate: frontend/src/lib/power/__tests__/hierarchy-links.test.ts;
// the owner reads the table with backend/scripts/print-office-links.ts.

export type LinkId =
  | "appointed-president" | "council-pm" | "same-ministry" | "appeals" | "same-court"
  | "appointed-governor" | "appointed-lt-governor" | "council-cm"
  | "under-pm" | "department-secretary" | "under-cabinet-secretary" | "state-head" | "state-officer" | "district-head" | "state-police" | "district-judge";

/** How the upper office stands to the lower one, on the line and over the group below. */
export const LINK_LABELS: Record<LinkId, string> = {
  "appointed-president": "Appointed by the President",
  "council-pm": "In the Council headed by the Prime Minister",
  "same-ministry": "Same ministry",
  appeals: "Appeals go to the Supreme Court",
  "same-court": "Same court",
  "appointed-governor": "Appointed by the Governor",
  "appointed-lt-governor": "Appointed by the Lieutenant Governor",
  "council-cm": "In the Council headed by the Chief Minister",
  "state-head": "Head of a State or Union Territory, appointed by the President",
  "under-pm": "Works directly under the Prime Minister",
  "department-secretary": "Secretary of a department in this ministry",
  "under-cabinet-secretary": "Works in the Cabinet Secretariat",
  "state-officer": "Officer of this government",
  "district-head": "Heads a District for this government",
  "state-police": "In the same police force",
  "district-judge": "Principal judge of a District",
};

/** The Constitution of India, Ministry of Law and Justice, as on 10 September 2026. */
const JK_ACT = "https://cdnbbsr.s3waas.gov.in/s395192c98732387165bf8e396c0f2dad2/uploads/2019/10/2019102914.pdf";
const UT_ACT = "https://dpar.py.gov.in/CCD/Section/UT_Act_1963.pdf";
const law = (label: string, quote: string, url: string): Source => ({ label, article: null, quote, url });
const article = (label: string, quote: string): Source => ({ ...law(`Article ${label}`, quote, CONSTITUTION_URL), article: /^\d+[A-Z]*/.exec(label)![0] });

export const BASES = {
  pm: article("75(1)", "The Prime Minister shall be appointed by the President"),
  council: article("74(1)", "There shall be a Council of Ministers with the Prime Minister at the head to aid and advise the President"),
  ministry: article("77(3)", "The President shall make rules for the more convenient transaction of the business of the Government of India, and for the allocation among Ministers of the said business."),
  "supreme-court": article("124(2)", "Every Judge of the Supreme Court shall be appointed by the President by warrant under his hand and seal"),
  "attorney-general": article("76(1)", "The President shall appoint a person who is qualified to be appointed a Judge of the Supreme Court to be Attorney-General for India."),
  cag: article("148(1)", "There shall be a Comptroller and Auditor-General of India who shall be appointed by the President by warrant under his hand and seal"),
  eci: article("324(2)", "the appointment of the Chief Election Commissioner and other Election Commissioners shall, subject to the provisions of any law made in that behalf by Parliament, be made by the President"),
  upsc: article("316(1)", "The Chairman and other members of a Public Service Commission shall be appointed, in the case of the Union Commission or a Joint Commission, by the President"),
  "cabinet-secretary": law("Cabinet Secretariat, Functions", "The Cabinet Secretariat functions directly under the Prime Minister. The administrative head of the Secretariat is the Cabinet Secretary", "https://cabsec.gov.in/about-us/functions"),
  secretary: law(LADDERS.union[0].source.label, LADDERS.union[0].source.quote!, LADDERS.union[0].source.url),
  "supreme-court-bench": article("124(1)", "There shall be a Supreme Court of India consisting of a Chief Justice of India"),
  appeals: article("132(1)", "An appeal shall lie to the Supreme Court from any judgment, decree or final order of a High Court in the territory of India"),
  "high-court": article("216", "Every High Court shall consist of a Chief Justice and such other Judges as the President may from time to time deem it necessary to appoint."),
  governor: article("155", "The Governor of a State shall be appointed by the President by warrant under his hand and seal."),
  administrator: article("239(1)", "every Union territory shall be administered by the President acting, to such extent as he thinks fit, through an administrator to be appointed by him"),
  "chief-minister": article("164(1)", "The Chief Minister shall be appointed by the Governor"),
  "state-council": article("163(1)", "There shall be a Council of Ministers with the Chief Minister at the head to aid and advise the Governor"),
  "state-officers": article("154(1)", "The executive power of the State shall be vested in the Governor and shall be exercised by him either directly or through officers subordinate to him"),
  "district-judges": article("233(1)", "Appointments of persons to be, and the posting and promotion of, district judges in any State shall be made by the Governor of the State"),
  // Three Union Territories have a Chief Minister, each under its own law.
  "chief-minister-IN-DL": article("239AA(5)", "The Chief Minister shall be appointed by the President"),
  "state-council-IN-DL": article("239AA(4)", "with the Chief Minister at the head to aid and advise the Lieutenant Governor in the exercise of his functions"),
  "chief-minister-IN-PY": law("Government of Union Territories Act 1963, section 45(1)", "The Chief Minister shall be appointed by the President", UT_ACT),
  "state-council-IN-PY": law("Government of Union Territories Act 1963, section 44(1)", "There shall be a Council of Ministers in each Union territory with the Chief Minister at the head", UT_ACT),
  "chief-minister-IN-JK": law("Jammu and Kashmir Reorganisation Act 2019, section 54(1)", "The Chief Minister shall be appointed by the Lieutenant Governor", JK_ACT),
  "state-council-IN-JK": law("Jammu and Kashmir Reorganisation Act 2019, section 53(1)", "with the Chief Minister at the head to aid and advise the Lieutenant Governor in the exercise of his functions", JK_ACT),
} satisfies Record<string, Source>;
export type BasisId = keyof typeof BASES;
