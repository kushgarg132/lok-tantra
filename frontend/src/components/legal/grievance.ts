/** The grievance contact (Story 13.7): from config only, never hard-coded. Null while unset or not one plain address. */
export function grievanceEmail(): string | null {
  const v = process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL?.trim() ?? "";
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v) ? v : null;
}

/** Date shown at the top of the legal pages; change it with the text. */
export const LEGAL_UPDATED = "18 December 2026";
