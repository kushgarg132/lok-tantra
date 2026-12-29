import { describe, expect, it } from "vitest";
import raw from "@/data/ls-2024.json";
import type { LsResults } from "@/types/views/ls-results";

const ls: LsResults = raw;
const seat = (state: string, name: string) => ls.seats.find((s) => s.state === state && s.name === name);
const SEATS = { "Andaman & Nicobar": 1, "Andhra Pradesh": 25, "Arunachal Pradesh": 2, Assam: 14, Bihar: 40, Chandigarh: 1, Chhattisgarh: 11, "Dadra Nagar Haveli & Daman Diu": 2, Delhi: 7, Goa: 2, Gujarat: 26, Haryana: 10, "Himachal Pradesh": 4, "Jammu & Kashmir": 5, Jharkhand: 14, Karnataka: 28, Kerala: 20, Ladakh: 1, Lakshadweep: 1, "Madhya Pradesh": 29, Maharashtra: 48, Manipur: 2, Meghalaya: 2, Mizoram: 1, Nagaland: 1, Odisha: 21, Puducherry: 1, Punjab: 13, Rajasthan: 25, Sikkim: 1, "Tamil Nadu": 39, Telangana: 17, Tripura: 2, "Uttar Pradesh": 80, Uttarakhand: 5, "West Bengal": 42 };

describe("Lok Sabha 2024, from the Election Commission's report", () => {
  it("has 543 seats, each once, and every State its own number", () => {
    expect(ls.seats).toHaveLength(543);
    expect(new Set(ls.seats.map((s) => `${s.state} ${s.no}`)).size).toBe(543);
    const by: Record<string, number> = {};
    for (const s of ls.seats) by[s.state] = (by[s.state] ?? 0) + 1;
    expect(by).toEqual(SEATS);
  });
  it("party seats add up to 543 and match the list of seats", () => {
    expect(ls.parties.reduce((n, p) => n + p.seats, 0)).toBe(543);
    for (const p of ls.parties) expect(ls.seats.filter((s) => s.party === p.code), p.code).toHaveLength(p.seats);
    expect(Object.fromEntries(ls.parties.slice(0, 4).map((p) => [p.code, p.seats]))).toEqual({ BJP: 240, INC: 99, SP: 37, AITC: 29 });
    expect(ls.parties[0].share).toBe(36.56);
    expect(ls.parties.reduce((n, p) => n + p.share, 0)).toBeLessThan(100);
  });
  it("writes out every party", () => {
    const code = new Set(ls.parties.map((p) => p.code));
    for (const p of ls.parties) expect(p.name.length, p.code).toBeGreaterThan(4);
    for (const s of ls.seats) expect(code.has(s.party), s.party).toBe(true);
  });
  it("knows the seats that the old page had wrong", () => {
    expect(seat("Karnataka", "Mandya")).toMatchObject({ winner: "H.D. Kumaraswamy", party: "JD(S)", votes: 851881, runnerUpParty: "INC", margin: 284620 });
    expect(seat("Uttar Pradesh", "Azamgarh")).toMatchObject({ winner: "Dharmendra Yadav", party: "SP", votes: 508239 });
    expect(seat("Madhya Pradesh", "Indore")).toMatchObject({ party: "BJP", votes: 1226751 });
    expect(seat("Gujarat", "Surat")).toMatchObject({ party: "BJP", votes: null, runnerUp: null, margin: null });
  });
  it("the margin is over the next candidate, never over NOTA", () => {
    expect(ls.seats.some((s) => /nota/i.test(s.runnerUp ?? ""))).toBe(false);
    for (const s of ls.seats) if (s.votes !== null) expect(s.margin, s.name).toBeGreaterThan(0);
  });
});
