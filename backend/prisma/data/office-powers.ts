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
    art("Register as voters from the age of 18, unless disqualified by law", "326"),
  ],
  constitution: [
    art("Constitutes India as a Union of States", "1"),
    art("Makes any law inconsistent with the Fundamental Rights void to that extent", "13"),
    art("Lets any person move the Supreme Court to enforce the Fundamental Rights", "32"),
    art("Can be amended only by Parliament, by the procedure it sets out, with ratification by half the States for some provisions", "368"),
  ],
  president: [
    art("Holds the executive power of the Union, exercised directly or through subordinate officers", "53"),
    art("Commands the Defence Forces of the Union, as regulated by law", "53"),
    art("Acts on the aid and advice of the Council of Ministers", "74"),
    art("Appoints the Prime Minister, and the other Ministers on the Prime Minister's advice", "75"),
    art("Summons and prorogues the Houses of Parliament and may dissolve the Lok Sabha", "85"),
    art("Assents to a Bill, withholds assent, or returns it to Parliament for reconsideration", "111"),
    art("May promulgate Ordinances at any time except when both Houses of Parliament are in session", "123"),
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
    art("Leads a Council of Ministers that is collectively responsible to the Lok Sabha", "75"),
    art("Advises the President on the appointment of the other Ministers", "75"),
    art("Communicates the Council of Ministers' decisions on administration and proposed laws to the President", "78"),
    art("Furnishes information on administration and legislation that the President asks for", "78"),
    convention(
      "By convention, holds office while commanding a majority in the Lok Sabha; a disputed majority is tested by a vote on the floor of the House",
      "S.R. Bommai v. Union of India (1994) 3 SCC 1 (floor test)",
    ),
  ],
  "council-of-ministers": [
    art("Aids and advises the President in exercising the President's functions", "74"),
    art("Is collectively responsible to the Lok Sabha", "75"),
    art("Serves during the pleasure of the President", "75"),
    art("May include a Minister who is not a Member of Parliament for at most six consecutive months", "75"),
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
    art("May, by an address from each House, ask the President to remove a judge of the Supreme Court or a High Court for proved misbehaviour or incapacity", "124", "217"),
    art("Approves Proclamations of Emergency and of President's Rule within the periods the Constitution sets", "352", "356"),
  ],
  "lok-sabha": [
    art("Represents the people, through members directly elected from territorial constituencies", "81"),
    art("Holds the Council of Ministers collectively responsible to it", "75"),
    art("Receives every Money Bill first, and may accept or reject the Rajya Sabha's recommendations on it", "109", "110"),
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
    art("Declares law that binds all courts in India", "141"),
    art("May pass any order needed to do complete justice in a case", "142"),
    art("Is a court of record, with the power to punish contempt of itself", "129"),
  ],
  "high-courts": [
    art("Issues writs to enforce the Fundamental Rights and for any other purpose", "226"),
    art("Superintends all courts and tribunals in its territory", "227"),
    art("Controls the district courts and the courts subordinate to them", "235"),
    statute("Hears appeals from the district courts and the courts subordinate to them", "Code of Civil Procedure, 1908; Bharatiya Nagarik Suraksha Sanhita, 2023"),
    art("May withdraw to itself a case pending in a subordinate court that involves a substantial question of constitutional law", "228"),
    art("Is a court of record, with the power to punish contempt of itself", "215"),
  ],
  "district-courts": [
    statute("Try criminal cases committed to the Court of Session", "Bharatiya Nagarik Suraksha Sanhita, 2023"),
    statute("Try civil suits within their jurisdiction", "Code of Civil Procedure, 1908"),
  ],
  governor: [
    art("Holds the executive power of the State, exercised directly or through subordinate officers", "154"),
    art("Acts on the aid and advice of the Council of Ministers, except where the Constitution requires discretion", "163"),
    art("Appoints the Chief Minister, and the other Ministers on the Chief Minister's advice", "164"),
    art("Appoints the district judges, in consultation with the High Court", "233"),
    art("Summons and prorogues the State Legislature and may dissolve the Legislative Assembly", "174"),
    art("Assents to a Bill, withholds assent, returns it, or reserves it for the President", "200"),
    art("May promulgate Ordinances at any time except when the Legislative Assembly is in session, or, in a State with a Legislative Council, when both Houses are in session", "213"),
    art("Grants pardons, reprieves and remissions for offences under State law", "161"),
    art("May report to the President that the State's government cannot be carried on under the Constitution", "356"),
  ],
  "chief-minister": [
    art("Heads the Council of Ministers that aids and advises the Governor", "163"),
    art("Advises the Governor on the appointment of the other Ministers", "164"),
    art("Communicates the Council of Ministers' decisions on administration and proposed laws to the Governor", "167"),
    art("Furnishes information on administration and legislation that the Governor asks for", "167"),
    art("Leads a Council of Ministers that is collectively responsible to the Legislative Assembly", "164"),
    convention(
      "By convention, holds office while commanding a majority in the Legislative Assembly; a disputed majority is tested by a vote on the floor of the House",
      "S.R. Bommai v. Union of India (1994) 3 SCC 1 (floor test)",
    ),
  ],
  "district-collector": [
    statute("Collects land revenue and maintains land records", "State land revenue codes"),
    statute("Acts as District Magistrate, with powers to maintain public order", "Bharatiya Nagarik Suraksha Sanhita, 2023"),
    statute("Is usually designated District Election Officer by the Election Commission, in consultation with the State Government", "Representation of the People Act, 1950, section 13AA"),
    statute("Chairs the District Disaster Management Authority", "Disaster Management Act, 2005, section 25"),
  ],
  "panchayat-raj": [
    art("Include a Gram Sabha of the village's voters, which exercises the powers and functions that State law gives it", "243A"),
    art("Have seats reserved for Scheduled Castes, Scheduled Tribes and women", "243D"),
    art("Prepare and implement plans for economic development and social justice, including Eleventh Schedule subjects, as State law provides", "243G"),
    art("May levy taxes, duties, tolls and fees that State law authorises", "243H"),
    art("Are elected in polls the State Election Commission conducts", "243K"),
  ],
  municipalities: [
    art("Have seats reserved for Scheduled Castes, Scheduled Tribes and women", "243T"),
    art("Prepare and implement plans for economic development and social justice, including Twelfth Schedule subjects, as State law provides", "243W"),
    art("May levy taxes, duties, tolls and fees that State law authorises", "243X"),
    art("Are elected in polls the State Election Commission conducts", "243ZA"),
  ],
  // ── Story 9.1: Institutions created by prisma/seed-offices.ts (office-catalogue.json) ──
  "finance-commission": [
    art("Recommends how the net proceeds of shared taxes are divided between the Union and the States, and among the States", "280"),
    art("Recommends the principles for grants-in-aid to the States from the Consolidated Fund of India", "280"),
  ],
  nhrc: [
    statute("Inquires into complaints of violation of human rights by a public servant, or of negligence in preventing it", "Protection of Human Rights Act, 1993, section 12"),
    statute("Recommends compensation or proceedings against those responsible after an inquiry", "Protection of Human Rights Act, 1993, section 18"),
  ],
  cvc: [
    statute("Supervises vigilance administration in the ministries and organisations of the Union", "Central Vigilance Commission Act, 2003, section 8"),
    statute("Inquires into offences alleged under the Prevention of Corruption Act, 1988 against specified public servants", "Central Vigilance Commission Act, 2003, section 8"),
  ],
  cic: [
    statute("Decides second appeals against the decisions of public authorities of the Union on requests for information", "Right to Information Act, 2005, section 19"),
    statute("May impose penalties on Central Public Information Officers", "Right to Information Act, 2005, section 20"),
  ],
  rbi: [
    statute("Has the sole right to issue bank notes in India", "Reserve Bank of India Act, 1934, section 22"),
    statute("Conducts monetary policy to keep inflation within the target the Government sets", "Reserve Bank of India Act, 1934, sections 45ZA-45ZB"),
    statute("Licenses and regulates banks", "Banking Regulation Act, 1949, sections 22 and 35"),
  ],
  "central-secretariat": [
    statute("Each Secretary heads the administration of a Department of the Government of India", "Government of India (Allocation of Business) Rules, 1961; Government of India (Transaction of Business) Rules, 1961"),
  ],
  "ut-administrator": [
    art("Administers a Union Territory on behalf of the President, under the designation the President gives", "239"),
    art("A Governor made administrator of an adjoining Union Territory acts there independently of the State's Council of Ministers", "239"),
  ],
  "state-council-of-ministers": [
    art("In a State, aids and advises the Governor in the exercise of the Governor's functions", "163"),
    art("In a State, is collectively responsible to the Legislative Assembly", "164"),
  ],
  "state-legislative-assembly": [
    art("In a State, is elected directly by the voters of the Assembly constituencies", "170"),
    art("In a State, makes laws on the subjects in the State List and the Concurrent List", "246"),
    art("In a State, holds the Council of Ministers collectively responsible to it", "164"),
  ],
  "state-legislative-council": [ // Story 10.12; Articles 171 and 197 are not in ARTICLES_DATA
    art("Takes part with the Legislative Assembly in making the State's laws on the subjects in the State List and the Concurrent List", "246"),
    statute("Has members elected by local bodies, graduates, teachers and the Legislative Assembly, and members the Governor nominates", "Representation of the People Act, 1950, Third Schedule"),
  ],
  "state-government": [
    statute("Conducts the business of the State Government under the Rules of Business the Governor makes", "Rules of Business of each State, made under Article 166(3)"),
  ],
  "state-police": [
    art("In a State, maintains public order and policing, both subjects of the State List", "246"),
  ],
  "state-election-commission": [
    art("Superintends, directs and controls elections to the Panchayats, including the electoral rolls", "243K"),
    art("Superintends, directs and controls elections to the Municipalities, including the electoral rolls", "243ZA"),
  ],
};

/** Every Article number a statement cites, sorted (for the seed check and the ARTICLES_DATA gap). */
export const citedArticles = (): string[] =>
  Array.from(new Set(Object.values(OFFICE_POWERS).flatMap((ps) => ps.flatMap((p) => p.articles))))
    .sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
