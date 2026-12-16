import { z } from "zod";
import statesUts from "./states-uts.json";
import lokSabhaPcs from "./lok-sabha-pcs.json";
import rajyaSabhaSeats from "./rajya-sabha-seats.json";

// Official-source files for Story 8.3. Parsed at import: a malformed file fails the seed and the tests.

const source = z.object({
  publisher: z.string().min(1),
  title: z.string().min(1),
  url: z.string().url(),
  retrievedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  licenceNote: z.string().min(1),
}).strict();

const iso = z.string().regex(/^IN-[A-Z]{2}$/);

export const statesUtsFile = z.object({
  source,
  rows: z.array(z.object({
    name: z.string().min(1),
    kind: z.enum(["state", "ut"]),
    isoCode: iso,
    legacyCode: z.string().regex(/^[A-Z]{2}$/), // equals StateUT.code
    lgdCode: z.string().nullable(),
  }).strict()),
}).strict().parse(statesUts);

export const lokSabhaPcsFile = z.object({
  source,
  rows: z.array(z.object({
    stateIso: iso,
    number: z.number().int().positive(),
    name: z.string().min(1),
    reservation: z.enum(["GEN", "SC", "ST"]),
  }).strict()),
}).strict().parse(lokSabhaPcs);

export const rajyaSabhaFile = z.object({
  source,
  states: z.array(z.object({ stateIso: iso, seats: z.number().int().positive() }).strict()),
  nominated: z.number().int().positive(),
}).strict().parse(rajyaSabhaSeats);

/** P7 code of a Lok Sabha constituency: PC-IN-<ISO state suffix>-<number within State>. */
export const pcCode = (stateIso: string, number: number) => `PC-${stateIso}-${number}`;
