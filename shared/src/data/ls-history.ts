export interface LsElection {
  /** The year polling began. */
  year: number;
  /** Seats filled at that election. */
  seats: number;
  /** Per cent of electors who voted. */
  turnout: number;
  source: string;
  largest?: { party: string; seats: number; source: string };
}

const ATLAS = "https://www.eci.gov.in/EBooks/atlas-2024/files/basic-html/page90.html";

/**
 * Turnout: Election Commission, Atlas 2024, table T28.1. Seats up to 2019: Press Information Bureau, General Election 2024
 * reference handbook, page 23 (https://static.pib.gov.in/WriteReadData/userfiles/GE2024/files/basic-html/page25.html).
 * The largest party is given only where an official paper was read (2026-12-29). The Commission's older reports are on a
 * site that asks programs to stay out, so 1951 to 2014 wait for someone to read them by hand.
 */
export const SEATS_SOURCE = "https://static.pib.gov.in/WriteReadData/userfiles/GE2024/files/basic-html/page25.html";
export const LS_HISTORY: LsElection[] = [
  { year: 1951, seats: 489, turnout: 45.67, source: ATLAS },
  { year: 1957, seats: 494, turnout: 47.74, source: ATLAS },
  { year: 1962, seats: 494, turnout: 55.42, source: ATLAS },
  { year: 1967, seats: 520, turnout: 61.04, source: ATLAS },
  { year: 1971, seats: 518, turnout: 55.27, source: ATLAS },
  { year: 1977, seats: 542, turnout: 60.49, source: ATLAS },
  { year: 1980, seats: 529, turnout: 56.92, source: ATLAS },
  { year: 1984, seats: 541, turnout: 64.01, source: ATLAS },
  { year: 1989, seats: 529, turnout: 61.95, source: ATLAS },
  { year: 1991, seats: 534, turnout: 55.88, source: ATLAS },
  { year: 1996, seats: 543, turnout: 57.94, source: ATLAS },
  { year: 1998, seats: 543, turnout: 61.97, source: ATLAS },
  { year: 1999, seats: 543, turnout: 59.99, source: ATLAS },
  { year: 2004, seats: 543, turnout: 58.07, source: ATLAS },
  { year: 2009, seats: 543, turnout: 58.21, source: ATLAS },
  { year: 2014, seats: 543, turnout: 66.44, source: ATLAS },
  { year: 2019, seats: 543, turnout: 67.4, source: ATLAS, largest: { party: "Bharatiya Janata Party", seats: 303, source: "https://static.pib.gov.in/WriteReadData/userfiles/GE2024/files/basic-html/page103.html" } },
  { year: 2024, seats: 543, turnout: 66.1, source: ATLAS, largest: { party: "Bharatiya Janata Party", seats: 240, source: "https://www.eci.gov.in/eci-backend/public/all_files/GE-2024-statistical-report/33-Constituency-Wise-Detailed-Result.pdf" } },
];
