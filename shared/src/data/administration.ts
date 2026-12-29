import { article, bnss, type Sourced } from "@/data/courts";

// Checked facts for the Administration page (redesign phase 5). Release gate: backend/src/lib/data/__tests__/institution-facts.test.ts.
// Left out for want of an official source: Chief Secretary, Tehsildar, Block Development Officer, village posts, police ranks.

export type Rung = { title: string; does: string; source: Sourced };
const manual = (quote: string): Sourced => ({
  label: "Central Secretariat Manual of Office Procedure, 16th edition (2022), paragraph 3.1", quote,
  url: "https://moef.gov.in/uploads/2017/09/CSMOP-2022-Sixteenth-Edition.pdf",
});

/** Top to bottom: a ministry in Delhi, and the magistrates of a district. */
export const LADDERS: { union: Rung[]; state: Rung[] } = {
  union: [
    { title: "Secretary", does: "Heads the ministry or department and is the Minister's main adviser.",
      source: manual("A Secretary to the Government of India is the administrative head of the Ministry/Department") },
    { title: "Special, Additional or Joint Secretary", does: "Runs one wing of the department, under the Secretary.",
      source: manual("in respect of the business falling within his/her wing, subject to the overall responsibility of the Secretary") },
    { title: "Director or Deputy Secretary", does: "Runs one division and acts on behalf of the Secretary.",
      source: manual("holds charge of a Secretariat Division") },
    { title: "Under Secretary", does: "Runs a branch made up of one or more sections.",
      source: manual("in charge of a Branch in a Ministry /Department consisting of one or more Sections") },
    { title: "Section Officer", does: "Runs a section, the basic unit where files are handled.",
      source: manual("in-charge of a Section, the primary unit of a Department") },
    { title: "Assistant Section Officer", does: "Deals with the files on the subjects given to them.",
      source: manual("Each Dealing Officer is allocated subjects") },
  ],
  state: [
    { title: "District Magistrate", does: "The head of the Executive Magistrates in a district, chosen by the State government.",
      source: bnss("14(1)", "shall appoint one of them to be the District Magistrate") },
    { title: "Additional District Magistrate", does: "Uses those powers of the District Magistrate that the State government gives them.",
      source: bnss("14(2)", "such Magistrate shall have such of the powers of a District Magistrate") },
    { title: "Sub-divisional Magistrate", does: "In charge of one part of a district, called a sub-division.",
      source: bnss("14(4)", "the Magistrate so placed in charge of a sub-division shall be called the Sub-divisional Magistrate") },
    { title: "Executive Magistrate", does: "Works under the District Magistrate. They keep the peace; they are not judges.",
      source: bnss("17(1)", "All Executive Magistrates shall be subordinate to the District Magistrate") },
  ],
};

export type Service = { name: string; short: string; source: Sourced };
export const SERVICES: Service[] = [
  { name: "Indian Administrative Service", short: "IAS",
    source: article("312", "The services known at the commencement of this Constitution as the Indian Administrative Service and the Indian Police Service shall be deemed to be services created by Parliament under this article") },
  { name: "Indian Police Service", short: "IPS",
    source: article("312", "The services known at the commencement of this Constitution as the Indian Administrative Service and the Indian Police Service shall be deemed to be services created by Parliament under this article") },
  { name: "Indian Forest Service", short: "IFoS",
    source: { label: "Ministry of Environment, Forest and Climate Change: set up in 1966 under the All India Services Act 1951", url: "https://moef.gov.in/index.php/indian-forest-service" } },
];
