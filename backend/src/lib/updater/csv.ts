// A small RFC 4180 reader (Story 8.16): quoted fields, doubled quotes, commas and line breaks inside quotes, a BOM.

/** Rows of cells. A trailing empty line is not a row. Throws on an unclosed quote, which would swallow the rest of the file. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === "") quoted = true; // a quote inside an unquoted cell is a character
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (quoted) throw new Error("csv: a quoted cell is never closed");
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Records keyed by the header row. */
export function csvRecords(text: string): Record<string, string>[] {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  return rows.filter((r) => r.some((c) => c !== "")).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

/** A CSV with only `columns` (in that order), quoting every cell. */
export function toCsv(records: Record<string, string>[], columns: readonly string[]): string {
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return [columns.map(q).join(","), ...records.map((r) => columns.map((c) => q(r[c] ?? "")).join(","))].join("\n") + "\n";
}
