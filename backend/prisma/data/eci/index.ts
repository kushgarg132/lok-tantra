import { z } from "zod";
import statesUts from "./states-uts.json";
import lokSabhaPcs from "./lok-sabha-pcs.json";
import rajyaSabhaSeats from "./rajya-sabha-seats.json";
import assemblyConstituencies from "./assembly-constituencies.json";
import councilSeats from "./council-seats.json";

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

/** Story 10.12: strength of each Legislative Council and who fills its seats (Art. 171(3)(a) to (e)). */
export const councilFile = z.object({
  sources: z.record(source),
  states: z.array(z.object({
    stateIso: iso, source: z.string(), seats: z.number().int().positive(),
    /** Null where the official text could not be read. */
    split: z.object({ localBodies: z.number().int(), graduates: z.number().int(), teachers: z.number().int(), assembly: z.number().int(), nominated: z.number().int() }).strict().nullable(),
  }).strict()),
}).strict().parse(councilSeats);

/** Story 10.2, written by scripts/build-assembly-constituencies.py. `alias`: the common spelling where it differs from the order's. */
export const assemblyFile = z.object({
  sources: z.record(source),
  states: z.array(z.object({ stateIso: iso, source: z.string(), validFrom: z.string().date().nullable() }).strict()),
  rows: z.array(z.object({
    stateIso: iso,
    number: z.number().int().positive(),
    name: z.string().min(1),
    reservation: z.enum(["GEN", "SC", "ST", "BL", "SANGHA"]), // Sikkim: Bhutia-Lepcha seats and the Sangha seat
    alias: z.string().min(1).optional(),
  }).strict()),
}).strict().parse(assemblyConstituencies);

/** P7 code of an Assembly Constituency: AC-IN-<ISO state suffix>-<number within State>. */
export const acCode = (stateIso: string, number: number) => `AC-${stateIso}-${number}`;

/** P7 code of a Lok Sabha constituency: PC-IN-<ISO state suffix>-<number within State>. */
export const pcCode = (stateIso: string, number: number) => `PC-${stateIso}-${number}`;
