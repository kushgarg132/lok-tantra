import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DuplicateList, MergeCheck, MergeTable, type Preview } from "../PersonMerge";

const person = (id: string, name: string) => ({
  id, name, dateOfBirth: "1960-05-04T00:00:00.000Z", stateCode: "KA", constituency: "Hampi", party: null,
  tenures: [{ startDate: "2020-01-01T00:00:00.000Z", endDate: null, position: { title: "Speaker" } }], _count: { tenures: 1, candidacies: 0 },
});
const preview: Preview = { keep: person("a", "Kavya Rao"), drop: person("b", "K. Rao"), blockers: [] };
const noop = () => undefined;

it("shows both records before a merge, and blocks it with the reason", () => {
  const h = renderToStaticMarkup(<MergeCheck data={preview} onMerge={noop} onSwap={noop} onCancel={noop} />);
  for (const s of ["Kavya Rao", "K. Rao", "Born: 1960-05-04", "Speaker, 2020-01-01 to today"]) expect(h).toContain(s);
  expect(h).not.toContain('disabled=""');
  const b = renderToStaticMarkup(<MergeCheck data={{ ...preview, blockers: ["wikidata lists them as two people"] }} onMerge={noop} onSwap={noop} onCancel={noop} />);
  expect(b).toContain("Cannot merge: wikidata lists them as two people.");
  expect(b).toMatch(/disabled=""[^>]*>Same person: merge/);
});

it("says what tells a pair apart, and offers the undo once", () => {
  const h = renderToStaticMarkup(<DuplicateList onPick={noop} data={{ people: 200, duplicates: 1, rate: 0.005, groups: [{ name: "K Rao", sameYear: false, people: [preview.keep, preview.drop] }] }} />);
  expect(h).toContain("(0.50%)");
  expect(h).toContain("Same name, a birth date is missing");
  const m = { id: "m", keptName: "Kavya Rao", droppedName: "K. Rao", mergedAt: "2026-12-27T10:00:00.000Z", undoneAt: null };
  expect(renderToStaticMarkup(<MergeTable rows={[m]} onUndo={noop} />)).toContain("Undo the merge of K. Rao");
  expect(renderToStaticMarkup(<MergeTable rows={[{ ...m, undoneAt: m.mergedAt }]} onUndo={noop} />)).not.toContain("<button");
});
