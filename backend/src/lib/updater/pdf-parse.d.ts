// pdf-parse ships no types; its lib entry skips the package index's debug code (Story 5.11).
declare module "pdf-parse/lib/pdf-parse.js" {
  export default function pdf(data: Uint8Array, options?: { max?: number }): Promise<{ text: string; numpages: number }>;
}
