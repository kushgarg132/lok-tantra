// Test files in the shapes of ECI's statistical reports (Story 10.8), written by hand: a stored-only zip for xlsx, a bare PDF.

export type Cell = string | number | null;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** One sheet with these rows, as inline strings and numbers. */
export function xlsx(rows: Cell[][]): Buffer {
  const sheet = `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => {
    const ref = `${String.fromCharCode(65 + c)}${i + 1}`;
    return v === null ? "" : typeof v === "number" ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
  }).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const name = Buffer.from("xl/worksheets/sheet1.xml"), data = Buffer.from(sheet);
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

/** The columns of the 2024 detailed results, after a preamble as the reports have. */
export const HEADINGS = ["STATE/UT NAME", "PC NO.", "PC NAME", "CANDIDATE NAME", "SEX", "AGE", "CATEGORY", "PARTY", "SYMBOL", "GENERAL", "POSTAL", "TOTAL"];
export const line = (state: string, no: number, seat: string, rank: number, name: string, party: string, votes: number): Cell[] =>
  [state, no, seat, `${rank} ${name}`, "FEMALE", 40, "GENERAL", party, "Cot", votes - 1, 1, votes];

/** A PDF with one page per list of [x, y, text], in 8 point Helvetica. */
export function pdf(pages: [number, number, string][][]): Buffer {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  pages.forEach((p, i) => {
    const stream = p.map(([x, y, t]) => `BT /F1 8 Tf ${x} ${y} Td (${t.replace(/[\\()]/g, "\\$&")}) Tj ET`).join("\n");
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
