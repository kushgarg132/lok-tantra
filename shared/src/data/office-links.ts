import type { OfficeId } from "./office-cards";

// What joins the twelve offices, how each holder can be removed, and how long they serve (redesign phase 3).
// Release gate: every entry has a quote copied from an official text and that text's address
// (frontend/src/lib/power/__tests__/office-links.test.ts). The owner reads the list with backend/scripts/print-office-links.ts.
// Note on Article 124(2): the 2024 official edition still prints the National Judicial Appointments Commission wording,
// which the Supreme Court struck down in 2015. The quote used here is the part that is the same in both.

export type LinkKind = "appoints" | "elects" | "answers-to" | "chairs" | "reports-to";

export interface Source {
  label: string;
  /** The Article number when our /constitution page shows this quote; else null and the chip opens `url`. */
  article: string | null;
  quote: string;
  url: string;
}
export interface OfficeLink {
  from: OfficeId; to: OfficeId; kind: LinkKind; source: Source;
  also?: Source[];
  note?: string;
  /** In force from and to (inclusive), YYYY-MM-DD; absent = since the office began, and still. */
  start?: string; end?: string;
}
export interface SourcedText { text: string; sources: Source[] }
export interface OfficeFacts { id: OfficeId; existsFrom: { date: string; source: Source }; removal: SourcedText; term: SourcedText }

/** The Constitution of India, Ministry of Law and Justice, as on 1 May 2024 (linked from legislative.gov.in). */
const CONSTITUTION = "https://cdnbbsr.s3waas.gov.in/s380537a945c7aaa788ccfcdf1b99b5d8f/uploads/2024/07/20240716890312078.pdf";
const EC_ACT = "https://egazette.gov.in/WriteReadData/2023/250952.pdf";

/** An Article whose quote our own Constitution page shows. */
const art = (label: string, quote: string): Source => ({ label: `Article ${label}`, article: /^\d+[A-Z]*/.exec(label)![0], quote, url: CONSTITUTION });
/** An Article, or a clause, that our page does not carry: the chip opens the official text. */
const official = (label: string, quote: string): Source => ({ label: `Article ${label}`, article: null, quote, url: CONSTITUTION });
const ecAct = (section: string, quote: string): Source => ({ label: `Election Commissioners Act 2023, section ${section}`, article: null, quote, url: EC_ACT });

const COMMENCEMENT = official("394", "the remaining provisions of this Constitution shall come into force on the twenty-sixth day of January, 1950");
const REPUBLIC = { date: "1950-01-26", source: COMMENCEMENT };
const DOMINION = {
  date: "1947-08-15",
  source: { label: "Prime Minister's Office, former Prime Ministers", article: null, quote: "Shri Jawaharlal Nehru August 15, 1947 to May 27, 1964", url: "https://www.pmindia.gov.in/en/former-prime-ministers/" },
};

const PM_APPOINTED = art("75(1)", "The Prime Minister shall be appointed by the President");
const MINISTERS_PLEASURE = art("75(2)", "The Ministers shall hold office during the pleasure of the President.");
const ANSWERS_TO_HOUSE = art("75(3)", "The Council of Ministers shall be collectively responsible to the House of the People.");
const EC_APPOINTED = art("324(2)", "the appointment of the Chief Election Commissioner and other Election Commissioners shall, subject to the provisions of any law made in that behalf by Parliament, be made by the President");
const JUDGE_REMOVED = official("124(4)", "A Judge of the Supreme Court shall not be removed from his office except by an order of the President passed after an address by each House of Parliament");
const MPS_ELECT_PRESIDENT = art("54", "The President shall be elected by the members of an electoral college consisting of the elected members of both Houses of Parliament");
const MPS_ELECT_VP = official("66(1)", "members of an electoral college consisting of the members of both Houses of Parliament");

export const OFFICE_LINKS: OfficeLink[] = [
  { from: "president", to: "pm", kind: "appoints", source: PM_APPOINTED },
  { from: "president", to: "council-of-ministers", kind: "appoints", note: "On the advice of the Prime Minister.",
    source: art("75(1)", "the other Ministers shall be appointed by the President on the advice of the Prime Minister") },
  { from: "president", to: "attorney-general", kind: "appoints",
    source: art("76(1)", "The President shall appoint a person who is qualified to be appointed a Judge of the Supreme Court to be Attorney-General for India.") },
  { from: "president", to: "supreme-court", kind: "appoints", note: "Every judge, including the Chief Justice.",
    source: art("124(2)", "Every Judge of the Supreme Court shall be appointed by the President by warrant under his hand and seal") },
  { from: "president", to: "eci", kind: "appoints", source: EC_APPOINTED, end: "2024-01-01" },
  // The Act came into force on 2 January 2024 (S.O. 35(E)).
  { from: "president", to: "eci", kind: "appoints", source: EC_APPOINTED, start: "2024-01-02",
    also: [ecAct("7(1)", "shall be appointed by the President on the recommendation of a Selection Committee consisting of")],
    note: "A committee of the Prime Minister, the Leader of the Opposition in the Lok Sabha and a Cabinet Minister recommends the name." },
  { from: "president", to: "cag", kind: "appoints",
    source: art("148(1)", "There shall be a Comptroller and Auditor-General of India who shall be appointed by the President by warrant under his hand and seal") },
  { from: "president", to: "upsc", kind: "appoints", note: "The Chairman and the other members.",
    source: official("316(1)", "The Chairman and other members of a Public Service Commission shall be appointed, in the case of the Union Commission or a Joint Commission, by the President") },
  { from: "pm", to: "council-of-ministers", kind: "chairs",
    source: art("74(1)", "There shall be a Council of Ministers with the Prime Minister at the head to aid and advise the President") },
  { from: "council-of-ministers", to: "lok-sabha", kind: "answers-to", source: ANSWERS_TO_HOUSE },
  { from: "vice-president", to: "rajya-sabha", kind: "chairs",
    source: art("64", "The Vice-President shall be ex officio Chairman of the Council of the States") },
  { from: "lok-sabha", to: "president", kind: "elects", source: MPS_ELECT_PRESIDENT, note: "Elected members of both Houses vote, with the elected members of the State Assemblies." },
  { from: "rajya-sabha", to: "president", kind: "elects", source: MPS_ELECT_PRESIDENT, note: "Elected members of both Houses vote, with the elected members of the State Assemblies." },
  { from: "lok-sabha", to: "vice-president", kind: "elects", source: MPS_ELECT_VP, note: "All members of both Houses vote." },
  { from: "rajya-sabha", to: "vice-president", kind: "elects", source: MPS_ELECT_VP, note: "All members of both Houses vote." },
  { from: "cag", to: "president", kind: "reports-to", note: "The President has the reports laid before both Houses of Parliament.",
    source: art("151(1)", "The reports of the Comptroller and Auditor-General of India relating to the accounts of the Union shall be submitted to the President, who shall cause them to be laid before each House of Parliament.") },
  { from: "upsc", to: "president", kind: "reports-to", note: "A yearly report, which the President has laid before both Houses of Parliament.",
    source: art("323(1)", "It shall be the duty of the Union Commission to present annually to the President a report as to the work done by the Commission") },
  { from: "cabinet-secretary", to: "pm", kind: "reports-to",
    source: { label: "Cabinet Secretariat, Functions", article: null, url: "https://cabsec.gov.in/about-us/functions",
      quote: "The Cabinet Secretariat functions directly under the Prime Minister. The administrative head of the Secretariat is the Cabinet Secretary" } },
];

export const OFFICE_FACTS: Record<OfficeId, OfficeFacts> = {
  president: {
    id: "president", existsFrom: REPUBLIC,
    removal: { text: "By impeachment, for violating the Constitution. Either House can bring the charge, and two-thirds of the total membership of each House must support it.", sources: [
      official("61(4)", "a resolution is passed by a majority of not less than two-thirds of the total membership of the House by which the charge was investigated"),
      official("56(1)(b)", "the President may, for violation of the Constitution, be removed from office by impeachment in the manner provided in article 61"),
    ] },
    term: { text: "Five years.", sources: [official("56(1)", "The President shall hold office for a term of five years from the date on which he enters upon his office")] },
  },
  pm: {
    id: "pm", existsFrom: DOMINION,
    removal: { text: "Ministers, including the Prime Minister, hold office during the pleasure of the President. The whole Council must keep the support of the Lok Sabha.", sources: [MINISTERS_PLEASURE, ANSWERS_TO_HOUSE] },
    term: { text: "No fixed term.", sources: [MINISTERS_PLEASURE] },
  },
  "council-of-ministers": {
    id: "council-of-ministers", existsFrom: DOMINION,
    removal: { text: "Ministers hold office during the pleasure of the President. The whole Council must keep the support of the Lok Sabha.", sources: [MINISTERS_PLEASURE, ANSWERS_TO_HOUSE] },
    term: { text: "No fixed term.", sources: [MINISTERS_PLEASURE] },
  },
  "cabinet-secretary": {
    id: "cabinet-secretary",
    existsFrom: { date: "1950-02-06", source: { label: "Cabinet Secretariat, former Cabinet Secretaries", article: null, quote: "Shri. N. R. Pillai 06/02/1950 13/05/1953", url: "https://cabsec.gov.in/about-us/former-cabinet-secretary-list" } },
    removal: { text: "A civil servant, who holds office during the pleasure of the President.", sources: [
      official("310(1)", "every person who is a member of a defence service or of a civil service of the Union or of an all-India service or holds any post connected with defence or any civil post under the Union holds office during the pleasure of the President"),
    ] },
    term: { text: "Set by service rules, not by the Constitution. The rules allow extensions up to four years in the post, and up to three months more.", sources: [
      { label: "All India Services rules, 2019 amendment", article: null, quote: "not exceeding three months, beyond the period of four years to the Cabinet Secretary", url: "https://documents.doptcirculars.nic.in/D2/D02ser/412HuXze9.PDF" },
    ] },
  },
  "attorney-general": {
    id: "attorney-general", existsFrom: REPUBLIC,
    removal: { text: "Holds office during the pleasure of the President.", sources: [art("76(4)", "The Attorney-General shall hold office during the pleasure of the President")] },
    term: { text: "No fixed term.", sources: [art("76(4)", "The Attorney-General shall hold office during the pleasure of the President")] },
  },
  "vice-president": {
    id: "vice-president", existsFrom: REPUBLIC,
    removal: { text: "By a resolution of the Rajya Sabha, passed by a majority of all its members at the time and agreed to by the Lok Sabha. It needs fourteen days' notice.", sources: [
      official("67(b)", "a Vice-President may be removed from his office by a resolution of the Council of States passed by a majority of all the then members of the Council and agreed to by the House of the People"),
    ] },
    term: { text: "Five years.", sources: [official("67", "The Vice-President shall hold office for a term of five years from the date on which he enters upon his office")] },
  },
  "lok-sabha": {
    id: "lok-sabha",
    // A provisional Parliament sat from 1950 until the first general election.
    existsFrom: { date: "1952-04-17", source: { label: "Parliament of India, Lok Sabha", article: null, quote: "Lok Sabha came into existence in 1952 April 17.", url: "https://sansad.in/ls" } },
    removal: { text: "The President can dissolve the House. The Speaker can be removed by a resolution passed by a majority of all its members at the time.", sources: [
      art("85(2)", "dissolve the House of the People"),
      official("94(c)", "may be removed from his office by a resolution of the House of the People passed by a majority of all the then members of the House"),
    ] },
    term: { text: "Five years, unless it is dissolved sooner.", sources: [art("83(2)", "The House of the People, unless sooner dissolved, shall continue for five years from the date appointed for its first meeting")] },
  },
  "rajya-sabha": {
    id: "rajya-sabha",
    existsFrom: { date: "1952-04-03", source: { label: "Rajya Sabha Secretariat, Rajya Sabha at Work", article: null, quote: "Thus the Rajya Sabha was initially constituted under the Constitution on that day.", url: "https://sansad.in/uploads/CHAPTER_2_00fa091868.pdf" } },
    removal: { text: "The House cannot be dissolved.", sources: [art("83(1)", "The Council of States shall not be subject to dissolution")] },
    term: { text: "The House is permanent. About a third of its members retire every second year.", sources: [
      art("83(1)", "as nearly as possible one-third of the members thereof shall retire as soon as may be on the expiration of every second year"),
    ] },
  },
  "supreme-court": {
    id: "supreme-court", existsFrom: REPUBLIC,
    removal: { text: "A judge can be removed only by an order of the President after both Houses ask for it, for proved misbehaviour or incapacity. Each House needs a majority of its total membership and two-thirds of those voting.", sources: [JUDGE_REMOVED] },
    term: { text: "Until the age of 65.", sources: [art("124(2)", "shall hold office until he attains the age of sixty-five years")] },
  },
  eci: {
    id: "eci", existsFrom: { date: "1950-01-25", source: { label: "Election Commission of India, About ECI", article: null, quote: "The Election Commission was established in accordance with the Constitution on 25th January 1950.", url: "https://www.eci.gov.in/about-eci" } },
    removal: { text: "The Chief Election Commissioner can be removed only in the same way as a Supreme Court judge. The other Commissioners can be removed only if the Chief Election Commissioner recommends it.", sources: [
      art("324(5)", "The Chief Election Commissioner shall not be removed from his office except in like manner and on the like grounds as a Judge of the Supreme Court"),
      JUDGE_REMOVED,
      ecAct("11(3)", "The other Election Commissioners shall not be removed from office except on the recommendation of the Chief Election Commissioner"),
    ] },
    term: { text: "Under the Act of 2023: six years, or until the age of 65, whichever is earlier.", sources: [
      ecAct("9(1)", "shall hold office for a term of six years from the date on which he assumes his office or till he attains the age of sixty-five years, whichever is earlier"),
    ] },
  },
  cag: {
    id: "cag", existsFrom: REPUBLIC,
    removal: { text: "Only in the same way as a Supreme Court judge.", sources: [
      art("148(1)", "shall only be removed from office in like manner and on the like grounds as a Judge of the Supreme Court"), JUDGE_REMOVED,
    ] },
    term: { text: "Six years, or until the age of 65, whichever is earlier.", sources: [
      { label: "CAG's Act 1971, section 4", article: null, quote: "The Comptroller and Auditor-General shall hold office for a term of six years from the date on which he assumes such office: Provided that where he attains the age of sixty-five years before the expiry of the said term of six years, he shall vacate such office on the date on which he attains the said Age", url: "https://cag.gov.in/en/page-duties-power-and-conditions-of-services-act" },
    ] },
  },
  upsc: {
    id: "upsc", existsFrom: REPUBLIC,
    removal: { text: "By an order of the President for misbehaviour, after the Supreme Court has held an inquiry and advised it. The President can also remove a member for insolvency, outside paid work or infirmity.", sources: [
      official("317(1)", "shall only be removed from his office by order of the President on the ground of misbehaviour after the Supreme Court, on reference being made to it by the President, has, on inquiry held"),
      official("317(3)", "Notwithstanding anything in clause (1), the President may by order remove from office the Chairman or any other member of a Public Service Commission"),
    ] },
    term: { text: "Six years, or until the age of 65, whichever is earlier.", sources: [
      official("316(2)", "shall hold office for a term of six years from the date on which he enters upon his office or until he attains, in the case of the Union Commission, the age of sixty-five years"),
    ] },
  },
};
