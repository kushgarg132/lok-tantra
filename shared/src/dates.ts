// Dates as YYYY-MM-DD (P9), for ?on= and Time Travel in both apps.

/** Today's date in India, YYYY-MM-DD. */
export const todayInIndia = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);

/** A real calendar date as YYYY-MM-DD (rejects 2024-02-30). */
export const isRealIsoDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
