import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";

export async function POST(req: NextRequest) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    if (me.role !== "super_admin") {
      return NextResponse.json({ error: "Only Super Admin can delete all members" }, { status: 403 });
    }

    const snap = await db.collection("members").get();
    const BATCH_SIZE = 500;
    for (let i = 0; i < snap.docs.length; i += BATCH_SIZE) {
      const batch = db.batch();
      snap.docs.slice(i, i + BATCH_SIZE).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    return NextResponse.json({ ok: true, deleted: snap.size });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
