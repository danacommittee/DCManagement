/**
 * Date helpers. All dates are plain "YYYY-MM-DD" strings (calendar days, no time zone).
 *
 * Arithmetic is done in UTC on purpose so the result never depends on the time zone of the
 * machine running the code (a Houston browser and a UTC Vercel server must agree on
 * "2026-11-28 + 1 day").
 *
 * "Today" is different: it depends on where the committee is. The browser uses the device's
 * local date (`today()`); the server uses APP_TIMEZONE (`todayInAppTz()`), which defaults to
 * Houston's time zone.
 */

/** Time zone the committee operates in. Override with APP_TIMEZONE (IANA name). */
export const APP_TIMEZONE = process.env.APP_TIMEZONE || "America/Chicago";

/** Returns YYYY-MM-DD for today in the device's local time zone (use in the browser). */
export function today(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Returns YYYY-MM-DD for `at` (default now) in APP_TIMEZONE (use on the server). */
export function todayInAppTz(at: Date | number = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Day of week (0=Sun … 6=Sat) for `at` (default now) in APP_TIMEZONE. */
export function dayOfWeekInAppTz(at: Date | number = new Date()): number {
  return new Date(todayInAppTz(at) + "T00:00:00Z").getUTCDay();
}

/** Returns YYYY-MM-DD for the date that is `delta` days from `date` */
export function addDays(date: string, delta: number): string {
  const d = new Date(date.slice(0, 10) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** Returns all dates (YYYY-MM-DD) in range [dateFrom, dateTo] inclusive */
export function getDatesInRange(dateFrom: string, dateTo: string): string[] {
  const from = (dateFrom || "").slice(0, 10);
  const to = (dateTo || "").slice(0, 10);
  if (!from || !to) return [];
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    out.push(d);
    if (out.length > 3660) break; // guard against bad data
  }
  return out;
}
