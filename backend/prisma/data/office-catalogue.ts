import { z } from "zod";
import catalogue from "./office-catalogue.json";

// Story 9.1 (CV-FR-2): every Union and State Office, before any holder is known. Parsed at import: a malformed file
// fails the seed and the tests. Seats (8.3, 10.2, 10.12) and District Offices (Epic 11) are not in this file.

const source = z.object({
  publisher: z.string().min(1),
  title: z.string().min(1),
  url: z.string().url(),
  retrievedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  licenceNote: z.string().min(1),
}).strict();

const slug = z.string().regex(/^[a-z][a-z0-9-]*$/);

export const officeCatalogue = z.object({
  sources: z.array(source).min(1),
  // Institutions the catalogue needs that seed.ts does not create; same fields as seed.ts `instData`.
  institutions: z.array(z.object({
    slug, name: z.string().min(1), type: z.string().min(1), branch: z.string().min(1), level: z.enum(["central", "state"]),
    description: z.string().min(1), constitutionalBasis: z.string().nullable(), parentSlug: slug,
    appointedBy: z.string().min(1).optional(),
  }).strict()),
  offices: z.array(z.object({
    key: z.string().regex(/^(union|parliament|state\.IN-[A-Z]{2}|hc\.[a-z0-9-]+)\.[a-z0-9-]+$/),
    title: z.string().min(1),
    institution: slug,
    jurisdiction: z.string().regex(/^IN(-[A-Z]{2})?$/),
    layer: z.enum(["UNION", "PARLIAMENT", "STATE"]),
    tier: z.enum(["A", "B"]),
    constitutionalBasis: z.string().regex(/^Art\. /).nullable(),
    /** Several holders at once (ministers, judges, Secretaries): one Position, many open Tenures (story D-1). */
    multiHolder: z.boolean(),
    /** Index into `sources`. */
    sourceRef: z.number().int().nonnegative(),
  }).strict()),
}).strict().superRefine((c, ctx) => {
  c.offices.forEach((o, i) => {
    if (o.sourceRef >= c.sources.length) ctx.addIssue({ code: "custom", path: ["offices", i, "sourceRef"], message: "no such source" });
  });
}).parse(catalogue);
