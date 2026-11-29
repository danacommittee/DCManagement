import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    const myRole = me.role;
    const myId = me.id;

    const { id } = await params;
    const body = await req.json();
    const updates: Record<string, unknown> = { updatedAt: Date.now() };
    if (typeof body.name === "string") updates.name = body.name;
    if (body.leaderId !== undefined) updates.leaderId = body.leaderId;
    if (body.leader2Id !== undefined) updates.leader2Id = body.leader2Id;
    if (Array.isArray(body.memberIds)) updates.memberIds = body.memberIds;
    if (typeof body.dayOfWeek === "number" && body.dayOfWeek >= 0 && body.dayOfWeek <= 6) updates.dayOfWeek = body.dayOfWeek;
    if (body.isWrapUp !== undefined) updates.isWrapUp = body.isWrapUp === true;

    const teamSnap = await db.collection("teams").doc(id).get();
    if (!teamSnap.exists) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const teamData = teamSnap.data();
    if (
      myRole !== "super_admin" &&
      teamData?.leaderId !== myId &&
      teamData?.leader2Id !== myId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await db.collection("teams").doc(id).update(updates);

    if (Array.isArray(body.memberIds)) {
      const memberIds = body.memberIds as string[];
      const batch = db.batch();
      const memberSnaps = await db.collection("members").get();
      for (const d of memberSnaps.docs) {
        const teamIds = Array.isArray(d.data().teamIds) ? (d.data().teamIds as string[]) : [];
        const hasTeam = teamIds.includes(id);
        const shouldHave = memberIds.includes(d.id);
        if (hasTeam !== shouldHave) {
          let next = [...teamIds];
          if (shouldHave && !next.includes(id)) next = [...next, id];
          if (!shouldHave) next = next.filter((t) => t !== id);
          batch.update(d.ref, { teamIds: next, updatedAt: Date.now() });
        }
      }
      await batch.commit();
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireMember(_req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    if (me.role !== "super_admin") {
      return NextResponse.json({ error: "Only Super Admin can delete teams" }, { status: 403 });
    }
    const { id } = await params;
    await db.collection("teams").doc(id).delete();
    const memberSnaps = await db.collection("members").where("teamIds", "array-contains", id).get();
    const batch = db.batch();
    for (const d of memberSnaps.docs) {
      const teamIds = (Array.isArray(d.data().teamIds) ? (d.data().teamIds as string[]) : []).filter((t) => t !== id);
      batch.update(d.ref, { teamIds, updatedAt: Date.now() });
    }
    await batch.commit();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
