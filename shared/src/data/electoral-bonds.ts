export interface BondRow { name: string; /** Rupees in crore. */ crore: number }
export interface Bonds { parties: BondRow[]; buyers: BondRow[]; encashedCrore: number; boughtCrore: number; from: string; to: string; source: string }

/**
 * Electoral bonds, 12 April 2019 to 15 February 2024, added up from the State Bank of India's own row-by-row lists as the
 * Election Commission published them (Part I: 18,871 bonds bought; Part II: 20,421 bonds encashed), read on 2026-12-29.
 * Bonds sold between March 2018 and 11 April 2019 are not in the lists. A party or company the bank spelled in more than
 * one way is one row here; companies with different names are never joined. `buyers` holds the twelve largest.
 */
export const BONDS: Bonds = {
  source: "https://www.eci.gov.in/disclosure-of-electoral-bonds",
  from: "2019-04-12",
  to: "2024-02-15",
  encashedCrore: 12769.0893,
  boughtCrore: 12155.5132,
  parties: [
    { name: "Bharatiya Janata Party", crore: 6060.5111 },
    { name: "All India Trinamool Congress", crore: 1609.5314 },
    { name: "Indian National Congress", crore: 1421.8655 },
    { name: "Bharat Rashtra Samithi", crore: 1214.7099 },
    { name: "Biju Janata Dal", crore: 775.5 },
    { name: "Dravida Munnetra Kazhagam", crore: 639 },
    { name: "Yuvajana Sramika Rythu Congress Party", crore: 337 },
    { name: "Telugu Desam Party", crore: 218.88 },
    { name: "Shiv Sena", crore: 159.3814 },
    { name: "Rashtriya Janata Dal", crore: 73.5 },
    { name: "Aam Aadmi Party", crore: 65.45 },
    { name: "Janata Dal (Secular)", crore: 43.5 },
    { name: "Sikkim Krantikari Morcha", crore: 36.5 },
    { name: "Nationalist Congress Party", crore: 31 },
    { name: "Janasena Party", crore: 21 },
    { name: "Samajwadi Party", crore: 14.05 },
    { name: "Janata Dal (United)", crore: 14 },
    { name: "Jharkhand Mukti Morcha", crore: 13.5 },
    { name: "Shiromani Akali Dal", crore: 7.26 },
    { name: "All India Anna Dravida Munnetra Kazhagam", crore: 6.05 },
    { name: "Sikkim Democratic Front", crore: 5.5 },
    { name: "Maharashtrawadi Gomantak Party", crore: 0.55 },
    { name: "Jammu and Kashmir National Conference", crore: 0.5 },
    { name: "Goa Forward Party", crore: 0.35 },
  ],
  buyers: [
    { name: "Future Gaming and Hotel Services", crore: 1368 },
    { name: "Megha Engineering and Infrastructures", crore: 966 },
    { name: "Qwik Supply Chain", crore: 410 },
    { name: "Vedanta", crore: 400.65 },
    { name: "Haldia Energy", crore: 377 },
    { name: "Essel Mining and Industries", crore: 224.5 },
    { name: "Western UP Power Transmission Company", crore: 220 },
    { name: "Keventer Foodpark Infra", crore: 195 },
    { name: "MKJ Enterprises", crore: 192.42 },
    { name: "Madanlal", crore: 185.5 },
    { name: "Bharti Airtel", crore: 183 },
    { name: "Yashoda Super Speciality Hospital", crore: 162 },
  ],
};
