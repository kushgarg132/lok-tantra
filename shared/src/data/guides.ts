import { article, bnss, type Sourced } from "@/data/courts";

// The guides (redesign phase 5): what a citizen can do, how a law is made, and eight short lessons. Each step names the text
// it rests on. Release gate: backend/src/lib/data/__tests__/guides.test.ts. A cost or time without an official source is left out.

export type Question = { ask: string; options: string[]; answer: number; why: string; article: string };
export type Guide = {
  slug: string; kind: "do" | "how" | "lesson"; title: string; lead: string;
  facts?: { cost?: string; time?: string };
  steps: { title: string; text: string; source: Sourced }[];
  /** Where to do it. */
  site?: { label: string; url: string };
  template?: string;
  questions?: Question[];
};

const act = (name: string, url: string) => (section: string, quote: string): Sourced => ({ label: `${name}, ${section === "preamble" ? section : `section${section.includes(" and ") ? "s" : ""} ${section}`}`, quote, url });
const page = (label: string, url: string) => (quote: string): Sourced => ({ label, quote, url });
const rti = act("Right to Information Act 2005", "https://cic.gov.in/sites/default/files/RTI_English.pdf");
const rpa50 = act("Representation of the People Act 1950", "https://www.ceo.kerala.gov.in/pdf/RI_ACT/A1950.pdf");
const rpa51 = act("Representation of the People Act 1951", "https://thc.nic.in/Central%20Governmental%20Acts/Representation%20of%20the%20People%20Act,%201951.pdf");
const police = act("Police Act 1861", "https://www.thc.nic.in/Central%20Governmental%20Acts/Police%20Act,%201861..pdf");
const form26 = page("Form 26, the candidate's affidavit (Puducherry election office)", "https://ceopuducherry.py.gov.in/admin/forms/form_26_english.pdf");
const rtiOnline = page("RTI Online, questions and answers", "https://rtionline.gov.in/faq.php");
const cpgrams = page("CPGRAMS, questions and answers", "https://pgportal.gov.in/Home/Faq");
const enrol = page("Election Commission of India, press release of 28 July 2022", "https://www.pib.gov.in/PressReleasePage.aspx?PRID=1845738&reg=48&lang=2");
const sciPil = page("Supreme Court of India, on its jurisdiction", "https://www.sci.gov.in/jurisdiction/");
const sciRules = page("Supreme Court of India, guidelines on letters and petitions", "https://cdnbbsr.s3waas.gov.in/s3ec0490f1f4972d133619a60c30f3559e/uploads/2024/01/2024011510.pdf");

export const GUIDES: Guide[] = [
  {
    slug: "rti", kind: "do", title: "Ask the government for information", lead: "Any public authority must answer a written question about the records it holds. You do not have to say why you ask.",
    facts: { time: "30 days for an answer. 48 hours when life or liberty is at stake.", cost: "A small fee set by rules. Free if you are below the poverty line." },
    site: { label: "RTI Online, for Central government offices", url: "https://rtionline.gov.in" },
    steps: [
      { title: "Find the right office", text: "Write to the Public Information Officer of the office that holds the record. If you pick the wrong office, it must pass your request on and tell you.",
        source: rti("6(3)", "shall transfer the application or such part of it as may be appropriate to that other public authority and inform the applicant immediately about such transfer") },
      { title: "Write your question", text: "Use English, Hindi or the official language of your area. Ask for exact records. Your contact details are the only personal details you must give.",
        source: rti("6(1) and 6(2)", "An applicant making request for information shall not be required to give any reason for requesting the information") },
      { title: "Send it and pay the fee", text: "Send it on paper, or online for Central government offices. A person below the poverty line pays no fee and attaches the certificate.",
        source: rtiOnline("no RTI fee is required to be paid by a citizen who is below poverty line") },
      { title: "Wait up to 30 days", text: "The officer must give the information or refuse with a reason from the Act. No answer in time counts as a refusal.",
        source: rti("7(1) and 7(2)", "within thirty days of the receipt of the request") },
      { title: "Appeal inside the same office", text: "If you are refused, or get no answer, write to the senior officer named for appeals within 30 days.",
        source: rti("19(1)", "prefer an appeal to such officer who is senior in rank") },
      { title: "Appeal to the Information Commission", text: "If that fails, a second appeal goes to the Central or State Information Commission within 90 days. The office must then show that its refusal was right.",
        source: rti("19(3)", "shall lie within ninety days") },
    ],
    template: "To\nThe Public Information Officer\n[Name of the office]\n[Address]\n\nSubject: Request for information under the Right to Information Act 2005\n\nPlease give me the following information:\n\n1. [First question. Name the record, the place and the dates.]\n2. [Second question]\n\nI am a citizen of India. I have paid the application fee by [how you paid].\n\n[Your name]\n[Your address]\n[Phone or email]\n[Date]",
  },
  {
    slug: "vote", kind: "do", title: "Get on the voters' list", lead: "You can vote only where your name is on the electoral roll. Every citizen aged 18 or over has the right to be on it.",
    site: { label: "Voters' Service Portal of the Election Commission", url: "https://voters.eci.gov.in" },
    steps: [
      { title: "Check that you can register", text: "You must be a citizen, 18 or older, and not barred by law.",
        source: article("326", "every person who is a citizen of India and who is not less than eighteen years of age") },
      { title: "Check your date", text: "Your age is counted on four dates a year: 1 January, 1 April, 1 July and 1 October. At 17 you can apply in advance.",
        source: enrol("17+ year old youngsters can now apply in advance for having their names enrolled in Voter’s list") },
      { title: "Register where you live", text: "Your constituency is the one where you ordinarily live. Owning a house somewhere is not enough.",
        source: rpa50("19 and 20", "A person shall not be deemed to be ordinarily resident in a constituency on the ground only that he owns") },
      { title: "Apply", text: "Apply to the Electoral Registration Officer of your constituency, on the portal or on paper.",
        source: rpa50("23(1)", "Any person whose name is not included in the electoral roll of a constituency may apply to the electoral registration officer") },
      { title: "Get your card, and check the roll", text: "After you are registered you get a voter identity card. Check that your name is still on the roll before each election.",
        source: enrol("After getting registered, he/she will be issued an Electoral Photo Identity Card (EPIC)") },
    ],
  },
  {
    slug: "grievance", kind: "do", title: "Complain about a government office", lead: "CPGRAMS is the Union government's complaints system. You can use it online or by post.",
    facts: { time: "21 days for an answer" },
    site: { label: "CPGRAMS", url: "https://pgportal.gov.in" },
    steps: [
      { title: "Check that it is the right place", text: "It does not take cases that are before a court, family disputes or RTI matters. A complaint about a State office is sent on to that State.",
        source: cpgrams("Subjudice cases or any matter concerning judgment given by any court") },
      { title: "Write it down", text: "There is no fixed form. Say what happened, where, when, and what you want done. Add copies of papers.",
        source: cpgrams("The grievance may be written on any plain sheet of paper") },
      { title: "Send it and keep the number", text: "Send it online, by post or through a Common Service Centre. You get a registration number. Use it to follow your complaint.",
        source: cpgrams("A unique registration number is given to each grievance") },
      { title: "Wait up to 21 days", text: "If it takes longer, the office must write to you and say why. If nothing comes, write to the Director of Public Grievances of that ministry.",
        source: cpgrams("In case of delay an interim reply with reasons for delay is required to be given") },
      { title: "Appeal if the answer is poor", text: "Rate the answer when the complaint is closed. If you are not satisfied, you can appeal within 30 days.",
        source: cpgrams("The appeal needs to be filed by the applicant within 30 days") },
    ],
  },
  {
    slug: "pil", kind: "do", title: "Go to court for the public", lead: "A public interest case asks a court to protect the rights of many people, not to settle one person's own dispute.",
    steps: [
      { title: "Check that it is a public matter", text: "The case must be about the public at large. A private dispute, such as one between a landlord and a tenant, is not accepted.",
        source: sciRules("No petition involving individual/ personal matter shall be entertained as a PIL matter") },
      { title: "Know who can file", text: "You do not have to be the person who was harmed. Any public-spirited person or group can file.",
        source: sciPil("may be moved not only by an aggrieved individual but also by a public-spirited individual or group of persons") },
      { title: "Choose the court", text: "A High Court can act on any right and on other legal wrongs in its area. The Supreme Court acts under Article 32 on fundamental rights.",
        source: article("226", "for the enforcement of any of the rights conferred by Part III and for any other purpose") },
      { title: "File a petition or write a letter", text: "The usual way is a written petition, best prepared with a lawyer. The Supreme Court also accepts a letter to the Chief Justice of India.",
        source: sciPil("by addressing a letter to the Hon’ble the Chief Justice of India highlighting the question of public importance") },
      { title: "Know which letters are taken up", text: "Letters are first checked against a list of subjects. It includes bonded labour, neglected children, unpaid minimum wages, police refusing a case and pollution.",
        source: sciRules("Letter-petitions falling under the following categories alone will ordinarily be entertained as Public Interest Litigation") },
    ],
  },
  {
    slug: "protest", kind: "do", title: "Protest peacefully", lead: "Meeting in public without weapons is a fundamental right. The State can limit it, but only for reasons the Constitution allows.",
    steps: [
      { title: "Know your right", text: "Every citizen may gather peacefully and without arms, and may speak freely.",
        source: article("19", "to assemble peaceably and without arms") },
      { title: "Know its limits", text: "A law may put reasonable limits on gatherings to protect public order or the sovereignty and integrity of India.",
        source: article("19", "in the interests of the sovereignty and integrity of India or public order, reasonable restrictions") },
      { title: "Ask the police first", text: "The police can require a licence for a gathering or march on a public road, and set its route and times. The licence is free. Your State or city may have its own rules, so ask the local police early.",
        source: police("30", "require by general or special notice that the persons convening or collecting such assembly or directing or promoting such procession shall apply for a licence") },
      { title: "Check for an order in your area", text: "A magistrate can forbid gatherings in a place by a written order in an urgent case. Such an order normally lasts two months at most.",
        source: bnss("163", "No order under this section shall remain in force for more than two months from the making thereof") },
      { title: "Challenge a wrong order", text: "Anyone affected can ask the magistrate to change or cancel the order. They must be heard, and a refusal must give reasons in writing.",
        source: bnss("163(5) and 163(7)", "on the application of any person aggrieved, rescind or alter any order made under this section") },
      { title: "If you are arrested", text: "You must be told why, may see a lawyer of your choice, and must be brought before a magistrate within 24 hours, not counting travel. These rights do not apply under a preventive detention law: there you must be told the grounds as soon as possible and may object to them.",
        source: article("22", "produced before the nearest magistrate within a period of twenty-four hours of such arrest") },
    ],
  },
  {
    slug: "contest", kind: "do", title: "Stand for election", lead: "You can stand for the Lok Sabha or a State assembly with a party or on your own.",
    facts: { cost: "Deposit of ₹25,000 for the Lok Sabha and ₹10,000 for an assembly. Half of that for a member of a Scheduled Caste or Scheduled Tribe." },
    steps: [
      { title: "For the Lok Sabha: 25 or older", text: "You must be a citizen and at least 25.",
        source: article("84", "in the case of a seat in the House of the People, not less than twenty-five years of age") },
      { title: "For a State assembly: 25 or older", text: "The age is the same. You must also be a citizen.",
        source: article("173", "in the case of a seat in the Legislative Assembly, not less than twenty-five years of age") },
      { title: "Be on a voters' list", text: "For the Lok Sabha, any constituency in India will do. For an assembly it must be one in that State. Reserved seats have further rules.",
        source: rpa51("4 and 5", "in the case of any other seat, he is an elector for any Parliamentary constituency") },
      { title: "Check that nothing bars you", text: "Holding an office of profit under the government, being bankrupt, or certain convictions can bar you.",
        source: article("102", "if he holds any office of profit under the Government of India or the Government of any State") },
      { title: "File your nomination paper", text: "Hand it to the returning officer before the last date. One voter of the constituency must propose you. Without a recognised party you need ten.",
        source: rpa51("33(1)", "unless the nomination paper is subscribed by ten proposers being electors of the constituency") },
      { title: "Swear an affidavit", text: "You must state under oath any pending criminal case and any conviction. A copy is put up for voters to read.",
        source: rpa51("33A", "also deliver to him an affidavit sworn by the candidate in a prescribed form") },
      { title: "Declare what you own and owe", text: "The affidavit also asks for your property and debts, those of your spouse and dependents, your income tax returns and your education.",
        source: form26("details of the assets (movable and immovable etc.) of myself, my spouse and all dependents") },
      { title: "Pay the deposit", text: "A nomination does not count without the deposit.",
        source: rpa51("34", "A candidate shall not be deemed to be duly nominated for election from a constituency unless he deposits or causes to be deposited") },
    ],
  },
  {
    slug: "bill", kind: "how", title: "How a Bill becomes law", lead: "A Bill is a draft law. Both Houses of Parliament must agree to it, and the President must sign it.",
    steps: [
      { title: "It starts in one House", text: "An ordinary Bill can start in the Lok Sabha or the Rajya Sabha. A Money Bill can start only in the Lok Sabha.",
        source: article("107", "a Bill may originate in either House of Parliament") },
      { title: "That House votes", text: "More than half of the members who are present and vote must say yes.",
        source: article("100", "shall be determined by a majority of votes of the members present and voting") },
      { title: "The other House votes", text: "Both Houses must agree to the same text, with the same changes.",
        source: article("107", "unless it has been agreed to by both Houses, either without amendment or with such amendments only as are agreed to by both Houses") },
      { title: "If the Houses disagree", text: "The President can call both Houses to sit and vote together. The same can happen when the second House waits more than six months.",
        source: article("108", "his intention to summon them to meet in a joint sitting") },
      { title: "A Money Bill is different", text: "The Rajya Sabha can only suggest changes, within 14 days. The Lok Sabha decides whether to take them.",
        source: article("109", "the House of the People may thereupon either accept or reject all or any of the recommendations of the Council of States") },
      { title: "The President signs", text: "The President can send an ordinary Bill back once. If the Houses pass it again, the President must sign it.",
        source: article("111", "the President shall not withhold assent therefrom") },
    ],
    questions: [
      { ask: "Where must a Money Bill start?", options: ["In the Rajya Sabha", "In the Lok Sabha", "In either House"], answer: 1, why: "Article 109 says a Money Bill shall not be introduced in the Council of States, which is the Rajya Sabha.", article: "109" },
      { ask: "The Houses cannot agree on an ordinary Bill. What can the President do?", options: ["Call a joint sitting", "Pass the Bill alone", "Send it to the Supreme Court for a vote"], answer: 0, why: "Article 108 lets the President call both Houses to sit and vote together.", article: "108" },
    ],
  },
  {
    slug: "amendment", kind: "how", title: "How the Constitution is changed", lead: "Changing the Constitution is harder than passing a law, so that a small majority cannot do it.",
    steps: [
      { title: "A Bill in either House", text: "Only Parliament can start it. A State assembly cannot.",
        source: article("368", "may be initiated only by the introduction of a Bill for the purpose in either House of Parliament") },
      { title: "A large majority in each House", text: "More than half of all members must say yes, and also at least two-thirds of those present and voting.",
        source: article("368", "by a majority of the total membership of that House and by a majority of not less than two-thirds of the members of that House present and voting") },
      { title: "Sometimes the States too", text: "Changes to the balance between the Union and the States also need the agreement of at least half of the State legislatures.",
        source: article("368", "ratified by the Legislatures of not less than one-half of the States") },
      { title: "The President must sign", text: "For this kind of Bill the President has no power to refuse or send it back.",
        source: article("368", "it shall be presented to the President who shall give his assent to the Bill") },
    ],
    questions: [
      { ask: "Which majority does each House need?", options: ["Half of those present", "Two-thirds of those present and voting, and more than half of all members", "Three-quarters of all members"], answer: 1, why: "Article 368 asks for both at once: more than half of the total membership, and two-thirds of those present and voting.", article: "368" },
      { ask: "When must State legislatures agree as well?", options: ["Always", "Never", "When the change touches things like the lists of subjects or the States' seats in Parliament"], answer: 2, why: "Article 368 lists the parts that need at least half of the State legislatures.", article: "368" },
    ],
  },
  {
    slug: "constitution", kind: "lesson", title: "The Constitution and your rights", lead: "The Constitution is the highest law of India. Every other law must fit it.",
    steps: [
      { title: "Rights come first", text: "The State cannot make a law that takes away a fundamental right. Such a law is void.",
        source: article("13", "The State shall not make any law which takes away or abridges the rights conferred by this Part") },
      { title: "Equal before the law", text: "The law must treat every person equally, citizen or not.",
        source: article("14", "The State shall not deny to any person equality before the law") },
      { title: "Life and liberty", text: "Nobody can lose their life or freedom unless a law allows it and is followed.",
        source: article("21", "No person shall be deprived of his life or personal liberty except according to procedure established by law") },
      { title: "A right to go to court", text: "If a fundamental right is broken, you can go straight to the Supreme Court. That is itself a right.",
        source: article("32", "The right to move the Supreme Court by appropriate proceedings for the enforcement of the rights conferred by this Part is guaranteed") },
    ],
    questions: [
      { ask: "What happens to a law that takes away a fundamental right?", options: ["It is void", "It lasts for five years", "Only the President can use it"], answer: 0, why: "Article 13 says such a law is void as far as it breaks the right.", article: "13" },
      { ask: "Who is protected by equality before the law?", options: ["Only voters", "Only citizens", "Every person"], answer: 2, why: "Article 14 speaks of any person, not only citizens.", article: "14" },
      { ask: "Which Article lets you go straight to the Supreme Court for a fundamental right?", options: ["Article 21", "Article 32", "Article 226"], answer: 1, why: "Article 32 guarantees it. Article 226 gives a similar power to the High Courts.", article: "32" },
    ],
  },
  {
    slug: "federalism", kind: "lesson", title: "The Union and the States", lead: "The Constitution shares power between the Union in Delhi and the States. Below them come panchayats and municipalities.",
    steps: [
      { title: "Three lists", text: "The Constitution lists who makes laws on what. The Union List is for Parliament, the State List for the States, and the Concurrent List for both.",
        source: article("246", "Parliament has exclusive power to make laws with respect to any of the matters enumerated in List I in the Seventh Schedule") },
      { title: "When the laws clash", text: "On a shared subject, the law of Parliament usually wins.",
        source: article("254", "the law made by the Legislature of the State shall, to the extent of the repugnancy, be void") },
      { title: "Sharing the money", text: "Every five years a Finance Commission says how taxes should be shared between the Union and the States.",
        source: article("280", "at the expiration of every fifth year") },
      { title: "New States", text: "Parliament can form a new State or change borders. It must first ask the State legislature for its views.",
        source: article("3", "form a new State by separation of territory from any State or by uniting two or more States") },
    ],
    questions: [
      { ask: "A State law and a law of Parliament clash on a shared subject. Which one usually wins?", options: ["The older one", "The State law", "The law of Parliament"], answer: 2, why: "Article 254 says the State law is void as far as it clashes, with an exception when the President has agreed to it.", article: "254" },
      { ask: "Who advises on how taxes are shared?", options: ["The Finance Commission", "The Election Commission", "The Supreme Court"], answer: 0, why: "Article 280 sets up a Finance Commission every five years.", article: "280" },
      { ask: "Who can form a new State?", options: ["The Governor", "Parliament", "The High Court"], answer: 1, why: "Article 3 gives this power to Parliament.", article: "3" },
    ],
  },
  {
    slug: "elections", kind: "lesson", title: "Elections", lead: "Voters choose the Lok Sabha and the State assemblies directly. An independent commission runs the elections.",
    steps: [
      { title: "One adult, one vote", text: "Every citizen aged 18 or over can be a voter, unless the law bars them.",
        source: article("326", "shall be on the basis of adult suffrage") },
      { title: "One list for everybody", text: "Nobody can be kept off the roll only because of religion, race, caste or sex.",
        source: article("325", "no person shall be ineligible for inclusion in any such roll") },
      { title: "The Election Commission", text: "It prepares the rolls and runs elections to Parliament, the State legislatures, and the offices of President and Vice-President.",
        source: article("324", "shall be vested in a Commission") },
      { title: "Reserved seats", text: "Some Lok Sabha seats are kept for members of Scheduled Castes and Scheduled Tribes, in step with their share of the population.",
        source: article("330", "Seats shall be reserved in the House of the People for") },
    ],
    questions: [
      { ask: "Who runs elections to the Lok Sabha?", options: ["The Prime Minister's Office", "The Supreme Court", "The Election Commission"], answer: 2, why: "Article 324 gives the Election Commission control of these elections.", article: "324" },
      { ask: "How old must a voter be?", options: ["18", "21", "25"], answer: 0, why: "Article 326 sets the age at 18.", article: "326" },
      { ask: "Can somebody be left off the roll because of caste?", options: ["Yes, in reserved seats", "No", "Only in State elections"], answer: 1, why: "Article 325 forbids it.", article: "325" },
    ],
  },
  {
    slug: "judiciary", kind: "lesson", title: "The courts", lead: "Courts settle disputes and protect rights. They are separate from the government.",
    steps: [
      { title: "One system", text: "District courts, High Courts and the Supreme Court form one ladder. What the Supreme Court decides binds every court.",
        source: article("141", "shall be binding on all courts within the territory of India") },
      { title: "A High Court for each State", text: "Some High Courts serve more than one State. Each watches over the courts in its area.",
        source: article("214", "There shall be a High Court for each State") },
      { title: "Orders that protect you", text: "High Courts can order any authority to act, or to stop, when it breaks the law.",
        source: article("226", "to issue to any person or authority, including in appropriate cases, any Government") },
      { title: "Kept apart from the government", text: "The Constitution tells the State to keep judges separate from the officers who carry out government orders.",
        source: article("50", "The State shall take steps to separate the judiciary from the executive in the public services of the State") },
    ],
    questions: [
      { ask: "Whose decisions bind every court in India?", options: ["The oldest High Court's", "The Supreme Court's", "The Law Ministry's"], answer: 1, why: "Article 141 says so.", article: "141" },
      { ask: "Can one High Court serve several States?", options: ["Yes", "No", "Only during an emergency"], answer: 0, why: "Article 231 lets Parliament set up a common High Court.", article: "231" },
      { ask: "Who watches over the courts in a State?", options: ["The Chief Minister", "The Governor", "The High Court"], answer: 2, why: "Article 227 gives the High Court superintendence over the courts in its area.", article: "227" },
    ],
  },
  {
    slug: "legislature", kind: "lesson", title: "Parliament", lead: "Parliament makes the laws of the Union, controls its money and questions its ministers.",
    steps: [
      { title: "Three parts", text: "Parliament is the President, the Rajya Sabha and the Lok Sabha.",
        source: article("79", "which shall consist of the President and two Houses to be known respectively as the Council of States and the House of the People") },
      { title: "How long they last", text: "The Lok Sabha lasts five years unless it is dissolved sooner. The Rajya Sabha is never dissolved: a third of its members retire every second year.",
        source: article("83", "The Council of States shall not be subject to dissolution") },
      { title: "It must meet", text: "There can be no gap of six months or more between two sessions.",
        source: article("85", "six months shall not intervene between its last sitting in one session and the date appointed for its first sitting in the next session") },
      { title: "It holds the purse", text: "No tax can be taken without a law, and the Lok Sabha votes on what ministries may spend.",
        source: article("265", "No tax shall be levied or collected except by authority of law") },
    ],
    questions: [
      { ask: "Which House is never dissolved?", options: ["The Rajya Sabha", "The Lok Sabha", "Both can be dissolved"], answer: 0, why: "Article 83 says the Council of States shall not be subject to dissolution.", article: "83" },
      { ask: "Who is part of Parliament besides the two Houses?", options: ["The Chief Justice", "The Attorney General", "The President"], answer: 2, why: "Article 79 counts the President as part of Parliament.", article: "79" },
      { ask: "Can the government collect a tax without a law?", options: ["Yes, for one year", "No", "Yes, if the Cabinet agrees"], answer: 1, why: "Article 265 forbids it.", article: "265" },
    ],
  },
  {
    slug: "executive", kind: "lesson", title: "The government", lead: "The executive carries out the laws. The President is its formal head. The Prime Minister and the ministers decide.",
    steps: [
      { title: "The President acts on advice", text: "The President must follow the advice of the Council of Ministers, but may ask it once to think again.",
        source: article("74", "shall, in the exercise of his functions, act in accordance with such advice") },
      { title: "How ministers are chosen", text: "The President appoints the Prime Minister, and the other ministers on the Prime Minister's advice.",
        source: article("75", "the other Ministers shall be appointed by the President on the advice of the Prime Minister") },
      { title: "They answer to the Lok Sabha", text: "The ministers stand or fall together. If the Lok Sabha no longer supports them, they must go.",
        source: article("75", "The Council of Ministers shall be collectively responsible to the House of the People") },
      { title: "The same in the States", text: "The Governor is the formal head of a State. The Chief Minister leads its ministers.",
        source: article("163", "There shall be a Council of Ministers with the Chief Minister at the head to aid and advise the Governor") },
    ],
    questions: [
      { ask: "To which House does the Council of Ministers answer?", options: ["The Rajya Sabha", "The Lok Sabha", "Neither"], answer: 1, why: "Article 75 makes it collectively responsible to the House of the People.", article: "75" },
      { ask: "Who chooses the other ministers in practice?", options: ["The Prime Minister", "The Speaker", "The Chief Justice"], answer: 0, why: "Article 75: the President appoints them on the Prime Minister's advice.", article: "75" },
      { ask: "The President disagrees with the ministers' advice. What can the President do?", options: ["Ignore it", "Dismiss Parliament", "Ask them once to reconsider"], answer: 2, why: "Article 74 allows one request. After that the President must follow the advice.", article: "74" },
    ],
  },
  {
    slug: "emergency", kind: "lesson", title: "Emergency powers", lead: "In a grave crisis the Constitution gives the Union more power for a limited time. Parliament must agree.",
    steps: [
      { title: "National emergency", text: "It needs a threat to India's security from war, attack from outside or armed rebellion. The Cabinet must ask for it in writing.",
        source: article("352", "whether by war or external aggression or armed rebellion") },
      { title: "Parliament must approve", text: "It ends after one month unless both Houses approve it. After that it needs a new vote every six months.",
        source: article("352", "cease to operate at the expiration of one month unless before the expiration of that period it has been approved by resolutions of both Houses of Parliament") },
      { title: "President's rule in a State", text: "If a State cannot be governed by the Constitution, the Union can take over its government. Both Houses must approve within two months.",
        source: article("356", "the Government of the State cannot be carried on in accordance with the provisions of this Constitution") },
      { title: "Rights that always stay", text: "Going to court for some rights can be suspended. Protection of life and liberty, and against unfair punishment, cannot.",
        source: article("359", "except articles 20 and 21") },
    ],
    questions: [
      { ask: "How soon must Parliament approve a national emergency?", options: ["Within one month", "Within six months", "It does not have to"], answer: 0, why: "Article 352 ends it after one month without the approval of both Houses.", article: "352" },
      { ask: "Which right can still be defended in court during an emergency?", options: ["None", "Only the right to property", "The right to life and liberty"], answer: 2, why: "Article 359 leaves out Articles 20 and 21.", article: "359" },
      { ask: "What is Article 356 about?", options: ["A war", "President's rule in a State", "A shortage of money"], answer: 1, why: "It applies when a State's government cannot be carried on under the Constitution.", article: "356" },
    ],
  },
  {
    slug: "ethics", kind: "lesson", title: "Keeping power honest", lead: "People in power handle public money and public trust. Several rules help you check on them.",
    steps: [
      { title: "Somebody checks the accounts", text: "The Comptroller and Auditor-General audits the government. Removing this officer is as hard as removing a Supreme Court judge.",
        source: article("148", "shall only be removed from office in like manner and on the like grounds as a Judge of the Supreme Court") },
      { title: "The reports are public", text: "The audit reports are placed before Parliament and the State legislatures.",
        source: article("151", "shall cause them to be laid before each House of Parliament") },
      { title: "No paid office on the side", text: "A member of Parliament cannot also hold a paid government post, unless a law allows it. Ministers are an exception.",
        source: article("102", "if he holds any office of profit under the Government of India or the Government of any State") },
      { title: "You can ask", text: "The right to information was made law to fight corruption and hold governments to account.",
        source: rti("preamble", "to contain corruption and to hold Governments and their instrumentalities accountable to the governed") },
    ],
    questions: [
      { ask: "Who audits the accounts of the Union?", options: ["The Finance Minister", "The Reserve Bank", "The Comptroller and Auditor-General"], answer: 2, why: "Articles 148 to 151 set up this office and its reports.", article: "148" },
      { ask: "Where do the audit reports on the Union go?", options: ["Only to the Prime Minister", "Before both Houses of Parliament", "To the Supreme Court"], answer: 1, why: "Article 151: the President has them laid before each House.", article: "151" },
      { ask: "Can a member of Parliament hold any paid government post?", options: ["No, unless a law allows that post", "Yes, always", "Only in their own State"], answer: 0, why: "Article 102 disqualifies a person who holds an office of profit. Ministers are an exception.", article: "102" },
    ],
  },
];
