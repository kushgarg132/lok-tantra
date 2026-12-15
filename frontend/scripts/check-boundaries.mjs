#!/usr/bin/env node
// Story 6.4: the frontend gets all data through the backend API. Fails (exit 1) when frontend
// code imports a server package or backend code, or when package.json depends on one.
// Run: npm run check:boundaries -w frontend
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FORBIDDEN_PACKAGES = ["@prisma/client", "prisma", "ioredis", "bullmq", "neo4j-driver", "@elastic/elasticsearch"];
// ../shared/src is compiled into the frontend (externalDir), so it is held to the same rule.
const SCAN = ["src", "next.config.mjs", "../shared/src"];
const EXT = /\.(c|m)?(t|j)sx?$/;

// static from, import()/require()/require.resolve() with a literal (template too), side-effect import
const IMPORT_RE = /(?:import|export)\s[^'"`]*?from\s*["']([^"']+)["']|\bimport\s*\(\s*["'`]([^"'`$]+)["'`]\s*\)|\brequire(?:\.resolve)?\s*\(\s*["'`]([^"'`$]+)["'`]\s*\)|\bimport\s*["'`]([^"'`]+)["'`]/gm;

function files(path) {
  const abs = join(root, path);
  if (!existsSync(abs)) return [];
  if (statSync(abs).isFile()) return [abs];
  return readdirSync(abs).flatMap((name) => (name === "node_modules" || name === ".next" ? [] : files(join(path, name))));
}

const problems = [];
for (const file of SCAN.flatMap(files).filter((f) => EXT.test(f))) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2] ?? m[3] ?? m[4];
    const line = text.slice(0, m.index).split("\n").length;
    const where = `${relative(root, file)}:${line}`;
    if (FORBIDDEN_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`))) {
      problems.push(`${where}  imports server package "${spec}"`);
    } else if (/(^|\/)backend(\/|$)/.test(spec)) {
      problems.push(`${where}  imports backend code "${spec}"`);
    } else if (spec.startsWith("@/lib/")) {
      const base = join(root, "src", spec.slice(2));
      const found = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"].some((s) => existsSync(base + s));
      if (!found) problems.push(`${where}  "${spec}" is not a frontend file (backend code?)`);
    }
  }
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) {
  for (const name of Object.keys(pkg[field] ?? {})) {
    if (FORBIDDEN_PACKAGES.includes(name) || /(^|\/)backend$/.test(name)) problems.push(`package.json  ${field} has server package "${name}"`);
  }
}

const tsconfig = readFileSync(join(root, "tsconfig.json"), "utf8");
if (/\.\.\/backend/.test(tsconfig)) problems.push(`tsconfig.json  maps a path into ../backend`);

if (problems.length) {
  console.error(`check:boundaries: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("check:boundaries: ok (no server packages or backend code in the frontend)");
