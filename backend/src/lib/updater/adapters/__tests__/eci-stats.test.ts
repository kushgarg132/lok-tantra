import { describe, expect, it } from "vitest";
import { cleanName } from "../eci-results";
import { partyName } from "../eci-stats";
import { readReport } from "../eci-stats/read";
import { HEADINGS, line, pdf, xlsx } from "./eci-report";

const noState = () => false;

describe("eci-stats reader", () => {
  it("xlsx: columns by heading, NOTA, rank cut off, sex, age and symbol never read", async () => {
    const seats = await readReport(xlsx([
      ["33 - Detailed Results"], HEADINGS,
      line("Bihar", 1, "Alphapur", 1, "Asha Devi", "XYZ", 700), line("Bihar", 1, "Alphapur", 2, "NOTA", "NOTA", 100),
      ["TURN OUT", null, null, null, null, null, null, null, null, null, null, 800],
    ]), noState);
    expect(seats).toEqual([{ state: "Bihar", no: 1, name: "Alphapur", members: 1, rows: [
      { name: "Asha Devi", party: "XYZ", votes: 700, nota: false, won: false }, { name: "NOTA", party: null, votes: 100, nota: true, won: false },
    ] }]);
  });

  it("xlsx: refuses votes that do not add up, and a file without the table", async () => {
    const bad = [HEADINGS, line("Bihar", 1, "Alphapur", 1, "Asha Devi", "XYZ", 700), ["TURN OUT", null, null, null, null, null, null, null, null, null, null, 800]];
    await expect(readReport(xlsx(bad), noState)).rejects.toThrow(/add up to 700, the report says 800/);
    await expect(readReport(xlsx([["List of Successful Candidates"], ["Asha Devi"]]), noState)).rejects.toThrow(/no table/);
    await expect(readReport(Buffer.from("PK\x03\x04 not a zip"), noState)).rejects.toThrow(/not a readable xlsx/);
  });

  it("pdf: a State line, a constituency line, a name wrapped at its hyphen, the closing total", async () => {
    const row = (y: number, name: string, votes: number): [number, number, string][] =>
      [[40, y, "1"], [70, y, name], [220, y, "XYZ"], [320, y, String(votes - 1)], [380, y, "1"], [440, y, String(votes)]];
    const seats = await readReport(pdf([[
      [40, 560, "Bihar"],
      [40, 520, "Sl"], [70, 520, "Candidate"], [220, 520, "Party"], [320, 520, "GENERAL"], [380, 520, "POSTAL"], [440, 520, "TOTAL"],
      [40, 500, "Constituency 1 - Alphapur TOTAL ELECTORS 999"],
      ...row(480, "Asha Devi", 700),
      [70, 455, "Ravi Kumar-"], ...row(450, "", 100).filter((c) => c[2] !== ""), [70, 445, "Sahu"],
      [40, 420, "TOTAL"], [440, 420, "800"],
    ]]), (s) => s === "Bihar");
    expect(seats).toMatchObject([{ state: "Bihar", no: 1, name: "Alphapur", rows: [{ name: "Asha Devi", party: "XYZ", votes: 700 }, { name: "Ravi Kumar-Sahu", votes: 100 }] }]);
  });

  it("a relative named to tell namesakes apart is cut off, a nickname stays", () => {
    expect(cleanName("PRADIP KUMAR SAHU S/O-LAXMIDHAR SAHU")).toBe("Pradip Kumar Sahu");
    expect(cleanName("Himanshu Sahoo F-late Ramesh Sahoo")).toBe("Himanshu Sahoo");
    expect(cleanName("Amarnath-patel Uraf-w-bhiya")).toBe("Amarnath-patel Uraf-w-bhiya");
  });
});

describe("eci-stats party names", () => {
  it("writes abbreviations out from 2022 on, and keeps unknown and older ones", () => {
    expect([partyName("GFP", 2022), partyName("bjp", 2022), partyName("SP", 2023)]).toEqual(["Goa Forward Party", "Bharatiya Janata Party", "Samajwadi Party"]);
    expect([partyName("BJP", 2017), partyName("NOPE", 2022), partyName(null, 2022)]).toEqual(["BJP", "NOPE", null]);
  });
});
