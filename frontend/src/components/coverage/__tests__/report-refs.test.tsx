import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PersonView } from "@/types/views/person";
import type { JurisdictionView } from "@/types/views/jurisdiction";

// Story 13.5 AC 1: every Fact block carries a ReportError with the right Fact references. The sheet itself opens in a
// portal (not rendered on the server), so a stub lists each block's references instead.
vi.mock("../ReportError", () => ({
  ReportError: ({ fact, fields }: { fact: string; fields: { ref: string }[] }) => <i data-fact={fact}>{fields.map((f) => f.ref).join(" ")}</i>,
}));

import { PersonTemplate } from "../PersonTemplate";
import { PlaceTemplate } from "../PlaceTemplate";

const blocks = (html: string) => Array.from(html.matchAll(/<i data-fact="([^"]*)">([^<]*)<\/i>/g)).map((m) => [m[1], m[2]]);
const provenance = { source: { id: "s", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: "licence not stated" }, sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };

describe("ReportError on Fact blocks", () => {
  it("/p: the header, each Office, the Lok Sabhas, each party spell and each activity block", () => {
    const tenure: PersonView["tenures"][number] = { id: "t1", positionId: "pos-1", title: "Member of Lok Sabha, Wayanad (Kerala)", institution: "Lok Sabha", layer: "PARLIAMENT", party: "Party A", termNo: 18,
      startDate: "2024-06-04", startDateApproximate: false, retiresOn: null, retirementAge: null, endDate: null, stale: false, provenance };
    const html = renderToStaticMarkup(<PersonTemplate person={{
      id: "p1", slug: "p1-asha-verma", name: { value: "Asha Verma", provenance }, aliases: [], dateOfBirth: null, photo: null, rank: "PARLIAMENT",
      lokSabhaTerms: { value: [18], provenance }, tenures: [tenure],
      partyHistory: [{ id: "t1", party: "Party A", from: "2024-06-04", fromApproximate: false, to: null, sources: [provenance] },
        { id: "h9", party: "Party B", from: "2010-01-01", fromApproximate: false, to: "2020-01-01", sources: [] }],
      candidacies: [{ id: "c1", election: { year: 2022, type: "assembly", kind: "general" }, constituency: { code: "AC-IN-KL-1", name: "Seat" }, party: null, votes: null, voteShare: null, result: null, provenance,
        affidavit: { id: "a1", totalAssets: null, totalLiabilities: null, education: null, filingUrl: "https://f.example", declaredCases: { count: 1, cases: [{ id: "k1", text: "x", sections: null, status: null }] }, provenance } }],
      activity: [{ legislature: "LS-18", session: "term", periodFrom: null, periodTo: null, provenance,
        figures: [{ id: "a1", kind: "ATTENDANCE_PCT", value: 80, note: null }, { id: "a2", kind: "QUESTIONS", value: null, note: "MINISTER" }] }],
    }} />);
    expect(blocks(html)).toEqual([
      ["Asha Verma", "Person.name#p1 Person.dateOfBirth#p1 Person.photoUrl#p1 Person.*#p1"],
      ["Member of Lok Sabha, Wayanad (Kerala)", "Tenure.personId#t1 Tenure.startDate#t1 Tenure.endDate#t1 Tenure.partyName#t1 Tenure.*#t1"],
      ["Lok Sabhas sat in", "Person.lokSabhaTerms#p1"],
      ["Party A", "Tenure.partyName#t1"], // a spell joined from Tenures
      ["Party B", "Person.*#p1"], // the party table is not a Fact entity
      ["Assembly election 2022, Seat", "CandidateRecord.partyName#c1 CandidateRecord.votes#c1 CandidateRecord.voteShare#c1 CandidateRecord.result#c1 CandidateRecord.*#c1"],
      ["Affidavits, Assembly election 2022", "Affidavit.totalAssets#a1 Affidavit.totalLiabilities#a1 Affidavit.education#a1 Affidavit.caseCount#a1 Affidavit.*#a1"],
      ["A case declared in 2022", "AffidavitCase.text#k1 AffidavitCase.sections#k1 AffidavitCase.status#k1 AffidavitCase.*#k1"],
      ["Activity in the House", "ActivityRecord.value#a1 ActivityRecord.value#a2"],
    ]);
  });

  it("/place: a held seat on its holder's Tenure, a vacant or unknown seat on the seat", () => {
    const pc = (n: string) => ({ code: `PC-IN-KL-${n}`, name: n, reservation: null });
    const place: JurisdictionView = { code: "IN-KL", name: "Kerala", kind: "STATE", reservation: null, parent: null, children: [], leadership: [], government: [], constituenciesProvenance: null,
      lokSabha: [
        { id: "ls1", constituency: pc("Wayanad"), state: "held", holder: { tenureId: "t1", person: { id: "p1", name: "Asha Verma", slug: "p1-asha-verma" }, party: null, since: "2024-06-04", sinceApproximate: false, stale: false, provenance } },
        { id: "ls2", constituency: pc("Alathur"), state: "vacant", since: "2026-11-22", stale: false, provenance },
      ],
      rajyaSabha: [{ id: "rs1", constituency: null, state: "unknown" }], assembly: [], candidates: null,
    };
    expect(blocks(renderToStaticMarkup(<PlaceTemplate place={place} />))).toEqual([
      ["Asha Verma", "Tenure.personId#t1 Tenure.partyName#t1 Tenure.startDate#t1"],
      ["Alathur", "Position.*#ls2"],
      ["Kerala", "Position.*#rs1"],
    ]);
  });
});
