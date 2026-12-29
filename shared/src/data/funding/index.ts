// ─── Types ────────────────────────────────────────────────────────────────────

export interface BondPartyReceipt {
  party: string;
  shortName: string;
  color: string;
  totalCr: number;          // ₹ crore
  phasesActive: number;
  ideology: string;
}

export interface BondDonor {
  name: string;
  sector: string;
  sectorColor: string;
  totalCr: number;
  primaryParty: string;     // largest recipient
  knownIssues?: string;     // ED/CBI probe, contract awarded, etc.
}

export interface BondPhase {
  phase: number;
  year: number;
  months: string;
  totalIssuedCr: number;
  saleDays: number;
}

export interface DonationSectorFlow {
  sector: string;
  color: string;
  totalCr: number;
  partyFlows: { party: string; amountCr: number }[];
}

// ─── Electoral Bond Data (SBI disclosure, Supreme Court order, March 2024) ───

export const BOND_PARTY_RECEIPTS: BondPartyReceipt[] = [
  { party: "Bharatiya Janata Party",    shortName: "BJP",    color: "#f97316", totalCr: 6566.11, phasesActive: 24, ideology: "Right-wing nationalism" },
  { party: "Trinamool Congress",        shortName: "TMC",    color: "#22c55e", totalCr: 1609.50, phasesActive: 20, ideology: "Bengal regionalism" },
  { party: "Indian National Congress",  shortName: "INC",    color: "#3b82f6", totalCr: 1421.89, phasesActive: 22, ideology: "Centre-left secularism" },
  { party: "Bharat Rashtra Samithi",    shortName: "BRS",    color: "#eab308", totalCr: 1214.72, phasesActive: 16, ideology: "Telangana regionalism" },
  { party: "Biju Janata Dal",           shortName: "BJD",    color: "#06b6d4", totalCr: 775.50,  phasesActive: 14, ideology: "Odisha regionalism" },
  { party: "Dravida Munnetra Kazhagam", shortName: "DMK",    color: "#ef4444", totalCr: 656.50,  phasesActive: 12, ideology: "Tamil regionalism" },
  { party: "YSR Congress Party",        shortName: "YSRCP",  color: "#8b5cf6", totalCr: 442.80,  phasesActive: 10, ideology: "Andhra regionalism" },
  { party: "Telugu Desam Party",        shortName: "TDP",    color: "#f59e0b", totalCr: 181.35,  phasesActive: 8,  ideology: "Andhra regionalism" },
  { party: "Shiv Sena (Shinde)",        shortName: "SS",     color: "#dc2626", totalCr: 164.50,  phasesActive: 6,  ideology: "Maharashtra regionalism" },
  { party: "Janata Dal (S)",            shortName: "JD(S)",  color: "#16a34a", totalCr: 88.50,   phasesActive: 6,  ideology: "Karnataka regionalism" },
  { party: "Others",                    shortName: "Others", color: "#94a3b8", totalCr: 754.83,  phasesActive: 24, ideology: "Various" },
];

export const BOND_DONORS: BondDonor[] = [
  { name: "Future Gaming & Hotel Services", sector: "Lottery & Gaming",        sectorColor: "#dc2626", totalCr: 1368, primaryParty: "DMK / TMC",  knownIssues: "ED investigation ongoing during bond period" },
  { name: "Megha Engineering & Infra",      sector: "Infrastructure",           sectorColor: "#f97316", totalCr: 966,  primaryParty: "BJP / BRS",  knownIssues: "Awarded ₹14,400 cr irrigation contracts in AP & Telangana" },
  { name: "Qwik Supply Chain",              sector: "Logistics",                sectorColor: "#8b5cf6", totalCr: 410,  primaryParty: "BJP",         knownIssues: "Formed shortly before bond purchase" },
  { name: "Vedanta Ltd",                    sector: "Mining & Metals",          sectorColor: "#b45309", totalCr: 400,  primaryParty: "BJP / BJD",  knownIssues: "Sterlite copper plant protests, environment clearance pending" },
  { name: "Haldia Energy Ltd",              sector: "Energy",                   sectorColor: "#f59e0b", totalCr: 377,  primaryParty: "TMC",         knownIssues: "Awarded power project in West Bengal" },
  { name: "Bharti Airtel",                  sector: "Telecom",                  sectorColor: "#06b6d4", totalCr: 247,  primaryParty: "BJP",         knownIssues: "AGR dues renegotiated post-bond purchase" },
  { name: "Essel Mining & Industries",      sector: "Mining & Metals",          sectorColor: "#b45309", totalCr: 224,  primaryParty: "BJP",         knownIssues: "Vedanta subsidiary" },
  { name: "DLF Commercial Developers",      sector: "Real Estate",              sectorColor: "#0891b2", totalCr: 170,  primaryParty: "INC",         knownIssues: "Land allocation cases in Delhi" },
  { name: "Torrent Power",                  sector: "Energy",                   sectorColor: "#f59e0b", totalCr: 117,  primaryParty: "BJP / INC",  knownIssues: "Power distribution licence renewals" },
  { name: "Sun Pharma",                     sector: "Pharmaceuticals",          sectorColor: "#22c55e", totalCr: 116,  primaryParty: "BJP",         knownIssues: "Drug pricing regulation under review" },
  { name: "Piramal Enterprises",            sector: "Finance & Pharma",         sectorColor: "#7c3aed", totalCr: 83,   primaryParty: "BJP",         knownIssues: "NBFC restructuring" },
  { name: "Welspun Group",                  sector: "Infrastructure",           sectorColor: "#f97316", totalCr: 78,   primaryParty: "BJP",         knownIssues: "Road contracts" },
];

export const BOND_PHASES: BondPhase[] = [
  { phase: 1,  year: 2018, months: "Mar 2018",       totalIssuedCr: 222,   saleDays: 10 },
  { phase: 2,  year: 2018, months: "May 2018",       totalIssuedCr: 695,   saleDays: 10 },
  { phase: 3,  year: 2018, months: "Nov 2018",       totalIssuedCr: 500,   saleDays: 10 },
  { phase: 4,  year: 2019, months: "Jan 2019",       totalIssuedCr: 1065,  saleDays: 10 },
  { phase: 5,  year: 2019, months: "Apr 2019",       totalIssuedCr: 1716,  saleDays: 10 },
  { phase: 6,  year: 2019, months: "Oct 2019",       totalIssuedCr: 700,   saleDays: 10 },
  { phase: 7,  year: 2020, months: "Jan 2020",       totalIssuedCr: 1324,  saleDays: 10 },
  { phase: 8,  year: 2020, months: "Oct 2020",       totalIssuedCr: 395,   saleDays: 10 },
  { phase: 9,  year: 2021, months: "Jan 2021",       totalIssuedCr: 1213,  saleDays: 10 },
  { phase: 10, year: 2021, months: "Apr 2021",       totalIssuedCr: 1251,  saleDays: 10 },
  { phase: 11, year: 2021, months: "Oct 2021",       totalIssuedCr: 944,   saleDays: 10 },
  { phase: 12, year: 2022, months: "Jan 2022",       totalIssuedCr: 1213,  saleDays: 10 },
  { phase: 13, year: 2022, months: "Apr 2022",       totalIssuedCr: 559,   saleDays: 10 },
  { phase: 14, year: 2022, months: "Jul 2022",       totalIssuedCr: 539,   saleDays: 10 },
  { phase: 15, year: 2022, months: "Oct 2022",       totalIssuedCr: 600,   saleDays: 10 },
  { phase: 16, year: 2023, months: "Jan 2023",       totalIssuedCr: 1293,  saleDays: 10 },
  { phase: 17, year: 2023, months: "Apr 2023",       totalIssuedCr: 400,   saleDays: 10 },
  { phase: 18, year: 2023, months: "Jul 2023",       totalIssuedCr: 778,   saleDays: 10 },
  { phase: 19, year: 2023, months: "Oct 2023",       totalIssuedCr: 905,   saleDays: 10 },
  { phase: 20, year: 2024, months: "Jan 2024",       totalIssuedCr: 3427,  saleDays: 30 },
];

// ─── Sector → Party Donation Flows ───────────────────────────────────────────

export const DONATION_SECTOR_FLOWS: DonationSectorFlow[] = [
  {
    sector: "Infrastructure & Construction",
    color: "#f97316",
    totalCr: 2800,
    partyFlows: [
      { party: "BJP",    amountCr: 1700 },
      { party: "BRS",    amountCr: 450 },
      { party: "TMC",    amountCr: 350 },
      { party: "INC",    amountCr: 200 },
      { party: "Others", amountCr: 100 },
    ],
  },
  {
    sector: "Mining & Metals",
    color: "#b45309",
    totalCr: 2100,
    partyFlows: [
      { party: "BJP",    amountCr: 1100 },
      { party: "BJD",    amountCr: 450 },
      { party: "INC",    amountCr: 300 },
      { party: "BRS",    amountCr: 150 },
      { party: "Others", amountCr: 100 },
    ],
  },
  {
    sector: "Lottery & Gaming",
    color: "#dc2626",
    totalCr: 1500,
    partyFlows: [
      { party: "TMC",    amountCr: 600 },
      { party: "BJP",    amountCr: 480 },
      { party: "DMK",    amountCr: 300 },
      { party: "Others", amountCr: 120 },
    ],
  },
  {
    sector: "Finance & Insurance",
    color: "#7c3aed",
    totalCr: 1200,
    partyFlows: [
      { party: "BJP",    amountCr: 750 },
      { party: "INC",    amountCr: 280 },
      { party: "TMC",    amountCr: 100 },
      { party: "Others", amountCr: 70 },
    ],
  },
  {
    sector: "Energy & Power",
    color: "#f59e0b",
    totalCr: 950,
    partyFlows: [
      { party: "BJP",    amountCr: 450 },
      { party: "TMC",    amountCr: 380 },
      { party: "INC",    amountCr: 80 },
      { party: "Others", amountCr: 40 },
    ],
  },
  {
    sector: "Pharmaceuticals",
    color: "#22c55e",
    totalCr: 800,
    partyFlows: [
      { party: "BJP",    amountCr: 550 },
      { party: "INC",    amountCr: 150 },
      { party: "DMK",    amountCr: 60 },
      { party: "Others", amountCr: 40 },
    ],
  },
  {
    sector: "Telecom & Technology",
    color: "#06b6d4",
    totalCr: 600,
    partyFlows: [
      { party: "BJP",    amountCr: 420 },
      { party: "INC",    amountCr: 120 },
      { party: "Others", amountCr: 60 },
    ],
  },
  {
    sector: "Real Estate",
    color: "#0891b2",
    totalCr: 500,
    partyFlows: [
      { party: "BJP",    amountCr: 220 },
      { party: "INC",    amountCr: 170 },
      { party: "TMC",    amountCr: 80 },
      { party: "Others", amountCr: 30 },
    ],
  },
];

// ─── Stats for summary panel ──────────────────────────────────────────────────

export const FUNDING_STATS = {
  totalBondIssuedCr: 16518,
  totalBondSoldCr: 16518,
  bondSchemeYears: "2018–2024",
  totalPhases: 20,
  scStruck: "13 Feb 2024",            // SC struck down scheme
  totalADRDonorsStudied: 10000,       // approximate ADR database
  mpsWithCriminalCases: 251,          // ADR 18th LS
  mpsAsCrorepatis: 504,               // ADR 18th LS: 93%
  avgAssetsCr: 30.7,                  // average declared assets
  partyExpenditureLimitCr: 0.95,      // ₹95 lakh per candidate (Assembly)
  partyExpenditureLimitLSCr: 0.975,   // ₹97.5 lakh per LS candidate
  source: "ADR, SBI (SC-mandated disclosure), ECI",
};
