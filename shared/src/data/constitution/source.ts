/** The Constitution of India, Ministry of Law and Justice, as on 1 May 2024 (linked from legislative.gov.in). */
export const CONSTITUTION_URL = "https://cdnbbsr.s3waas.gov.in/s380537a945c7aaa788ccfcdf1b99b5d8f/uploads/2024/07/20240716890312078.pdf";

export const PREAMBLE = `WE, THE PEOPLE OF INDIA, having solemnly resolved to constitute India into a SOVEREIGN SOCIALIST SECULAR DEMOCRATIC REPUBLIC and to secure to all its citizens:
JUSTICE, social, economic and political;
LIBERTY of thought, expression, belief, faith and worship;
EQUALITY of status and of opportunity;
and to promote among them all
FRATERNITY assuring the dignity of the individual and the unity and integrity of the Nation;
IN OUR CONSTITUENT ASSEMBLY this twenty-sixth day of November, 1949, do HEREBY ADOPT, ENACT AND GIVE TO OURSELVES THIS CONSTITUTION.`;

const NJAC = "The words about the National Judicial Appointments Commission are not in force. The Supreme Court struck down the 99th Amendment on 16 October 2015, but the official edition still prints it.";
const COOPERATIVES = "In 2021 the Supreme Court held that this Part applies only to co-operative societies that work in more than one State and to those in Union territories.";
/** Words the official edition prints although a court has struck them down or narrowed them. From the edition's own footnotes; Part IXB from the judgment of 20 July 2021. */
export const COURT_NOTES: Record<string, string> = {
  ...Object.fromEntries(["124", "124A", "124B", "124C", "127", "128", "217", "222", "224", "224A", "231"].map((n) => [n, NJAC])),
  ...Object.fromEntries(["ZH", "ZI", "ZJ", "ZK", "ZL", "ZM", "ZN", "ZO", "ZP", "ZQ", "ZR", "ZS", "ZT"].map((s) => [`243${s}`, COOPERATIVES])),
  "31C": "Parts of this Article are not in force. The Supreme Court struck down its last words in 1973, and in 1980 the wording by which the 42nd Amendment had widened it.",
  "368": "Clauses (4) and (5) are not in force. The Supreme Court struck them down in 1980 (Minerva Mills v. Union of India).",
  "371D": "Clause (5) and its proviso are not in force. The Supreme Court struck them down in 1986 (P. Sambamurthy v. State of Andhra Pradesh).",
};
