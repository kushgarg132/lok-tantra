/** The question for "Explain this", or null when the selection is too short, too long or inside a field. */
export function explainQuestion(selection: string, { inEditable }: { inEditable: boolean }): string | null {
  const text = selection.trim().replace(/\s+/g, " ");
  if (inEditable || text.length < 3 || text.length > 300) return null;
  return `What does "${text}" mean?`;
}
