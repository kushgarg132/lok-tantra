// No imports: safe to load where Redis must not open (the updater applier, routes).

export type DateInput = Date | string | null | undefined;

/** Throws before the write if a date is invalid or the tenure ends before it starts. */
export function assertTenureDates(startDate: DateInput, endDate: DateInput): void {
  const start = startDate == null ? null : new Date(startDate);
  const end = endDate == null ? null : new Date(endDate);
  if (start && Number.isNaN(start.getTime())) throw new Error("Tenure startDate is not a valid date");
  if (end && Number.isNaN(end.getTime())) throw new Error("Tenure endDate is not a valid date");
  if (start && end && end < start) throw new Error("Tenure endDate is before startDate");
}
