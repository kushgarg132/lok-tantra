// Power statements per Institution slug (Story 2.3), seeded into `powerStatements` (and `powers` = their texts).
// Rules (story Decision 3): one factual sentence each, present tense, what the Office does or may do; no value words;
// parallel Offices (President/Governor, PM/CM, Lok Sabha/Rajya Sabha, SC/High Courts, Panchayats/Municipalities) get
// parallel statements. Articles are bare numbers (ConstitutionArticle.number). A power no Article grants names its
// law or reference in `source` ("statute" for laws, rules and government resolutions; "convention" for practice).
import type { PowerStatement } from "@/types/power-explorer";

const art = (text: string, ...articles: string[]): PowerStatement => ({ text, articles, basis: "constitution", source: null });
const statute = (text: string, source: string): PowerStatement => ({ text, articles: [], basis: "statute", source });
const convention = (text: string, source: string): PowerStatement => ({ text, articles: [], basis: "convention", source });

export const OFFICE_POWERS: Record<string, PowerStatement[]> = {
  people: [
    art("Elect the members of the Lok Sabha by adult suffrage", "81", "326"),
    art("Elect the members of the State Legislative Assemblies by adult suffrage", "170", "326"),
    art("Every citizen aged 18 or over is entitled to be registered as a voter, unless disqualified by law", "326"),
  ],
  constitution: [
    art("Constitutes India as a Union of States", "1"),
    art("Makes any law inconsistent with the Fundamental Rights void to that extent", "13"),
    art("Lets any person move the Supreme Court to enforce the Fundamental Rights", "32"),
    art("Can be amended only by Parliament, by the procedure it sets out", "368"),
  ],
  president: [
    art("Holds the executive power of the Union, exercised directly or through subordinate officers", "53"),
    art("Commands the Defence Forces of the Union, as regulated by law", "53"),
    art("Acts on the aid and advice of the Council of Ministers", "74"),
    art("Appoints the Prime Minister, and the other Ministers on the Prime Minister's advice", "75"),
    art("Summons and prorogues the Houses of Parliament and may dissolve the Lok Sabha", "85"),
    art("Assents to a Bill, withholds assent, or returns it to Parliament for reconsideration", "111"),
    art("May promulgate Ordinances when both Houses of Parliament are not in session", "123"),
    art("Grants pardons, reprieves and remissions of punishment", "72"),
    art("Appoints the Governors and the judges of the Supreme Court and the High Courts", "155", "124", "217"),
    art("May proclaim a national emergency, President's Rule in a State, or a financial emergency", "352", "356", "360"),
  ],
  "vice-president": [
    art("Is ex officio Chairman of the Rajya Sabha", "64"),
    art("Acts as President when that office is vacant, until a new President takes office", "65"),
    art("Discharges the President's functions while the President is unable to", "65"),
  ],
  pm: [
    art("Heads the Council of Ministers that aids and advises the President", "74"),
    art("Advises the President on the appointment of the other Ministers", "75"),
    art("Communicates the Council of Ministers' decisions on administration and proposed laws to the President", "78"),
    art("Furnishes information on administration and legislation that the President asks for", "78"),
    convention(
      "By convention, the Prime Minister is the leader who commands a majority in the Lok Sabha, tested on the floor of the House",
      "S.R. Bommai v. Union of India (1994) 3 SCC 1",
    ),
  ],
  "council-of-ministers": [
    art("Aids and advises the President in exercising the President's functions", "74"),
    art("Is collectively responsible to the Lok Sabha", "75"),
    art("Ministers hold office during the pleasure of the President", "75"),
    art("A Minister who is not a Member of Parliament for six consecutive months ceases to be a Minister", "75"),
    art("Conducts the Union's business under rules the President makes allocating it among Ministers", "77"),
  ],
  "cabinet-secretary": [
    statute("Heads the Cabinet Secretariat, which provides secretarial assistance to the Cabinet and its committees", "Government of India (Allocation of Business) Rules, 1961"),
    statute("Oversees the observance of the rules for transacting the Union government's business", "Government of India (Transaction of Business) Rules, 1961"),
  ],
  "attorney-general": [
    art("Gives advice to the Government of India on legal matters referred by the President", "76"),
    art("Performs the other legal duties the President assigns", "76"),
    art("Has the right of audience in all courts in India", "76"),
    art("May speak in either House of Parliament and its committees, without a vote", "88"),
  ],
  cag: [
    art("Audits the accounts of the Union and of the States", "149"),
    art("Advises the President on the form in which Union and State accounts are kept", "150"),
    art("Reports on the Union's accounts to the President, who lays the reports before Parliament", "151"),
    art("Reports on a State's accounts to its Governor, who lays the reports before the State Legislature", "151"),
  ],
  eci: [
    art("Superintends, directs and controls elections to Parliament, the State Legislatures, and the offices of President and Vice-President", "324"),
    art("Prepares the electoral rolls for these elections", "324"),
    art("Gives its opinion to the President on whether a Member of Parliament is disqualified", "103"),
    art("Gives its opinion to the Governor on whether a member of the State Legislature is disqualified", "192"),
    statute("Registers political parties", "Representation of the People Act, 1951, section 29A"),
    convention(
      "Applies the Model Code of Conduct to parties and candidates from the announcement of an election until its results",
      "Election Commission of India, Model Code of Conduct for the Guidance of Political Parties and Candidates",
    ),
  ],
  upsc: [
    art("Conducts examinations for appointments to the services of the Union", "320"),
    art("Is consulted on methods of recruitment, and on appointments, promotions and transfers", "320"),
    art("Is consulted on disciplinary matters affecting civil servants of the Union", "320"),
    art("Presents an annual report to the President, which is laid before Parliament", "323"),
  ],
  "niti-aayog": [
    statute("Gives policy advice to the Union and State governments", "Cabinet Secretariat Resolution of 1 January 2015 constituting NITI Aayog"),
    statute("Works with the States on national development priorities", "Cabinet Secretariat Resolution of 1 January 2015 constituting NITI Aayog"),
    statute("Monitors and evaluates the implementation of programmes", "Cabinet Secretariat Resolution of 1 January 2015 constituting NITI Aayog"),
  ],
  parliament: [
    art("Consists of the President and two Houses, the Rajya Sabha and the Lok Sabha", "79"),
    art("Makes laws for the whole or any part of India on the subjects in the Union and Concurrent Lists", "245", "246"),
    art("Passes the annual budget and authorises withdrawals from the Consolidated Fund of India", "112", "113", "114"),
    art("Amends the Constitution by the procedure in Article 368", "368"),
    art("May remove the President by impeachment", "61"),
    art("May remove a judge of the Supreme Court or a High Court for proved misbehaviour or incapacity", "124", "217"),
    art("Approves Proclamations of Emergency and of President's Rule within the periods the Constitution sets", "352", "356"),
  ],
  "lok-sabha": [
    art("Its members are directly elected from territorial constituencies", "81"),
    art("The Council of Ministers is collectively responsible to it", "75"),
    art("Money Bills can be introduced only in the Lok Sabha", "109", "110"),
    art("Votes on the demands for grants", "113"),
  ],
  "rajya-sabha": [
    art("Represents the States and Union Territories; its State members are elected by the State Legislative Assemblies", "80"),
    art("Is not dissolved; one-third of its members retire every second year", "83"),
    art("May recommend changes to a Money Bill within 14 days; the Lok Sabha may accept or reject them", "109"),
    art("May, by a two-thirds resolution, let Parliament legislate on a State List subject", "249"),
    art("May, by a two-thirds resolution, let Parliament create a new All-India Service", "312"),
  ],
  "supreme-court": [
    art("Hears disputes between the Union and the States, or between States", "131"),
    art("Hears appeals from the High Courts in constitutional, civil and criminal cases", "132", "133", "134"),
    art("May grant special leave to appeal from any court or tribunal in India", "136"),
    art("Issues writs to enforce the Fundamental Rights", "32"),
    art("Gives its opinion on questions of law or fact that the President refers to it", "143"),
    art("Its decisions declare law that binds all courts in India", "141"),
    art("May pass any order needed to do complete justice in a case", "142"),
    art("Is a court of record, with the power to punish contempt of itself", "129"),
  ],
  "high-courts": [
    art("Issues writs to enforce the Fundamental Rights and for any other purpose", "226"),
    art("Superintends all courts and tribunals in its territory", "227"),
    art("May withdraw to itself a case pending in a subordinate court that involves a substantial question of constitutional law", "228"),
    art("Is a court of record, with the power to punish contempt of itself", "215"),
  ],
  "district-courts": [
    art("District judges are appointed by the Governor in consultation with the High Court", "233"),
    art("The High Court controls the district courts and the courts subordinate to them", "235"),
    statute("Courts of Session try criminal cases committed to them", "Bharatiya Nagarik Suraksha Sanhita, 2023"),
    statute("Civil courts try civil suits within their jurisdiction", "Code of Civil Procedure, 1908"),
  ],
  governor: [
    art("Holds the executive power of the State, exercised directly or through subordinate officers", "154"),
    art("Acts on the aid and advice of the Council of Ministers, except where the Constitution requires discretion", "163"),
    art("Appoints the Chief Minister, and the other Ministers on the Chief Minister's advice", "164"),
    art("Summons and prorogues the State Legislature and may dissolve the Legislative Assembly", "174"),
    art("Assents to a Bill, withholds assent, returns it, or reserves it for the President", "200"),
    art("May promulgate Ordinances when the State Legislature is not in session", "213"),
    art("Grants pardons, reprieves and remissions for offences under State law", "161"),
    art("May report to the President that the State's government cannot be carried on under the Constitution", "356"),
  ],
  "chief-minister": [
    art("Heads the Council of Ministers that aids and advises the Governor", "163"),
    art("Advises the Governor on the appointment of the other Ministers", "164"),
    art("Communicates the Council of Ministers' decisions on administration and proposed laws to the Governor", "167"),
    art("Furnishes information on administration and legislation that the Governor asks for", "167"),
    art("The Council of Ministers is collectively responsible to the Legislative Assembly", "164"),
  ],
  "district-collector": [
    statute("Collects land revenue and maintains land records", "State land revenue codes"),
    statute("Acts as District Magistrate, with powers to maintain public order", "Bharatiya Nagarik Suraksha Sanhita, 2023"),
    statute("Serves as District Election Officer", "Representation of the People Act, 1950, section 13AA"),
    statute("Chairs the District Disaster Management Authority", "Disaster Management Act, 2005, section 25"),
  ],
  "panchayat-raj": [
    art("The Gram Sabha exercises the powers and functions that State law gives it", "243A"),
    art("Seats are reserved for Scheduled Castes, Scheduled Tribes and women", "243D"),
    art("Panchayats prepare and implement plans for economic development and social justice, including Eleventh Schedule subjects, as State law provides", "243G"),
    art("May levy taxes, duties, tolls and fees that State law authorises", "243H"),
    art("Their elections are conducted by the State Election Commission", "243K"),
  ],
  municipalities: [
    art("Seats are reserved for Scheduled Castes, Scheduled Tribes and women", "243T"),
    art("Municipalities prepare and implement plans for economic development and social justice, including Twelfth Schedule subjects, as State law provides", "243W"),
    art("May levy taxes, duties, tolls and fees that State law authorises", "243X"),
    art("Their elections are conducted by the State Election Commission", "243ZA"),
  ],
};

/** Every Article number a statement cites, sorted (for the seed check and the ARTICLES_DATA gap). */
export const citedArticles = (): string[] =>
  Array.from(new Set(Object.values(OFFICE_POWERS).flatMap((ps) => ps.flatMap((p) => p.articles))))
    .sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
