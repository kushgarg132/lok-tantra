import { Prisma } from "@prisma/client";
import { expect, it } from "vitest";
import { lookalikes, type PersonRow } from "../match";
import { PERSON_REFS } from "../merge";

// The merge itself runs on a real Postgres: merge.integration.test.ts.

it("a merge moves every column that names a Person: a new model must be added to PERSON_REFS", () => {
  const known = PERSON_REFS.map((r) => `${r.table}.${r.column}`);
  const models = Prisma.dmmf.datamodel.models;
  const direct = models.flatMap((m) => m.fields.filter((f) => f.type === "Person" && f.relationFromFields?.length).map((f) => `${m.name}.${f.relationFromFields![0]}`));
  const plain = models.flatMap((m) => m.fields.filter((f) => f.name === "personId" || (f.name === "entityId" && m.fields.some((x) => x.name === "entityType"))).map((f) => `${m.name}.${f.name}`));
  const missing = Array.from(new Set([...direct, ...plain])).filter((c) => !known.includes(c));
  // Other entity types only: see the comment of each model.
  expect(missing).toEqual([]);
});

it("the name of an alias, or the same words in another order, is a possible duplicate", () => {
  const p: PersonRow = { id: "p", name: "Rajiv Ranjan Singh", dateOfBirth: null, stateCode: null, constituency: null };
  const hint = { system: "x", value: "1", name: "Lalan Singh" };
  expect(lookalikes(hint, [p], new Set())).toEqual([]);
  expect(lookalikes(hint, [p], new Set(), () => 1)).toEqual([p]); // score by alias (similar.ts)
  expect(lookalikes(hint, [p], new Set(["p"]), () => 1)).toEqual([]);
});
