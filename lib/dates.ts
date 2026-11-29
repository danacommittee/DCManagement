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

/**
 * Friendly label for a YYYY-MM-DD date: "Sat, Nov 28" (adds the year when it isn't this year).
 * Pass `relative` to say "Today" / "Yesterday" / "Tomorrow" when it applies.
 */
export function formatDay(date: string, opts: { relative?: boolean; todayStr?: string } = {}): string {
  const d = (date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return date;
  const t = opts.todayStr ?? today();
  if (opts.relative) {
    if (d === t) return "Today";
    if (d === addDays(t, -1)) return "Yesterday";
    if (d === addDays(t, 1)) return "Tomorrow";
  }
  const dt = new Date(d + "T00:00:00Z");
  const sameYear = d.slice(0, 4) === t.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(dt);
}

/** "Nov 28 – Dec 7" style range for events. */
export function formatDayRange(from: string, to: string, todayStr: string = today()): string {
  const a = (from || "").slice(0, 10);
  const b = (to || "").slice(0, 10);
  if (!a) return "";
  if (!b || a === b) return formatDay(a, { todayStr });
  return `${formatDay(a, { todayStr })} – ${formatDay(b, { todayStr })}`;
}
