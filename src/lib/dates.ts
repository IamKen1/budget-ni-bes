/**
 * The family lives in Manila, but the server (Vercel) runs in UTC. Dates the
 * forms save are the picked day at UTC midnight (`new Date("YYYY-MM-DD")`), so
 * anything the server dates on its own has to use the same convention — using
 * `new Date()` instead would date a 7 AM Manila entry as the previous day
 * (23:00 UTC), dropping it into the wrong day/cutoff.
 */
const MANILA_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's date in Manila, as YYYY-MM-DD. */
export function manilaTodayISO(now: Date = new Date()): string {
  return MANILA_DATE.format(now);
}

/** Today in Manila, stored the same way the forms store a picked date (UTC midnight). */
export function manilaToday(now: Date = new Date()): Date {
  return new Date(`${manilaTodayISO(now)}T00:00:00Z`);
}
