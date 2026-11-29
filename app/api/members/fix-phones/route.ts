import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";
import { toE164 } from "@/lib/phone";

export async function POST(req: NextRequest) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    if (me.role !== "super_admin") {
      return NextResponse.json({ error: "Only Super Admin can fix phone numbers" }, { status: 403 });
    }

    const snap = await db.collection("members").get();
    let updated = 0;
    let scanned = 0;
    let batch = db.batch();
    let batchSize = 0;
    const now = Date.now();

    for (const doc of snap.docs) {
      const data = doc.data();
      const rawPhone = typeof data.phone === "string" ? data.phone : "";
      const normalized = toE164(rawPhone);
      scanned += 1;
      if (!normalized || normalized === rawPhone) continue;

      batch.update(doc.ref, { phone: normalized, updatedAt: now });
      updated += 1;
      batchSize += 1;

      if (batchSize >= 400) {
        await batch.commit();
        batch = db.batch();
        batchSize = 0;
      }
    }

    if (batchSize > 0) {
      await batch.commit();
    }

    return NextResponse.json({ ok: true, updated, scanned });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

