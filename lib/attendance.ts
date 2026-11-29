import type { Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { db } from "@/lib/firebase-admin";

/**
 * Find the attendance record for a team on a date, keeping event and ad-hoc records apart.
 * Ad-hoc records may have `eventId: null` or no eventId field at all (older records), and
 * Firestore's `where("eventId", "==", null)` does not match a missing field, so ad-hoc
 * records are filtered in memory.
 */
export async function findAttendanceDoc(
  teamId: string,
  date: string,
  eventId: string | null
): Promise<QueryDocumentSnapshot | null> {
  const base = db.collection("attendance").where("teamId", "==", teamId).where("date", "==", date);
  if (eventId) {
    const snap = await base.where("eventId", "==", eventId).limit(1).get();
    return snap.empty ? null : snap.docs[0];
  }
  const snap = await base.get();
  return snap.docs.find((d) => !d.data().eventId) ?? null;
}

/**
 * Attendance query narrowed by date on the server, so older records aren't cut off by a limit.
 * With no date filter it returns the most recent `fallbackLimit` records.
 */
export function attendanceQuery(opts: { date?: string | null; from?: string | null; to?: string | null; fallbackLimit?: number }): Query {
  let q: Query = db.collection("attendance");
  if (opts.date) return q.where("date", "==", opts.date);
  if (opts.from) q = q.where("date", ">=", opts.from);
  if (opts.to) q = q.where("date", "<=", opts.to);
  q = q.orderBy("date", "desc");
  if (!opts.from && !opts.to) q = q.limit(opts.fallbackLimit ?? 500);
  return q;
}
