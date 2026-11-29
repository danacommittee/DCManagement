import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";
import { toE164 } from "@/lib/phone";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    const { id } = await params;
    const myId = me.id;
    const myRole = me.role as string | undefined;
    const isSuperAdmin =
      typeof myRole === "string" &&
      myRole.trim().toLowerCase().replace(/\s+/g, "_") === "super_admin";
    const isSelf = id === myId;

    // Only Super Admin can edit other users; everyone can edit their own safe fields
    if (!isSelf && !isSuperAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const targetRef = db.collection("members").doc(id);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) return NextResponse.json({ error: "Member not found" }, { status: 404 });
    const body = await req.json();
    const updates: Record<string, unknown> = { updatedAt: Date.now() };
    // Only Super Admin can change roles/teamIds; members/admins can edit their own profile fields + notification prefs
    if (isSuperAdmin && typeof body.role === "string" && ["member", "admin", "super_admin"].includes(body.role)) {
      updates.role = body.role;
    }
    if (typeof body.title === "string") updates.title = body.title;
    if (typeof body.firstName === "string") updates.firstName = body.firstName;
    if (typeof body.lastName === "string") updates.lastName = body.lastName;
    if (typeof body.itsNumber === "string") updates.itsNumber = body.itsNumber;
    if (typeof body.phone === "string") {
      const raw = body.phone.trim();
      if (!raw) {
        updates.phone = "";
      } else {
        const normalized = toE164(raw);
        if (!normalized) {
          return NextResponse.json({ error: "Invalid phone number format" }, { status: 400 });
        }
        updates.phone = normalized;
      }
    }
    if (isSuperAdmin && typeof body.email === "string") {
      const newEmail = body.email.trim().toLowerCase();
      if (!newEmail) return NextResponse.json({ error: "Email cannot be empty" }, { status: 400 });
      const clash = await db.collection("members").where("email", "==", newEmail).limit(2).get();
      if (clash.docs.some((d) => d.id !== id)) {
        return NextResponse.json({ error: "Another member already uses this email" }, { status: 409 });
      }
      updates.email = newEmail;
    }
    if (typeof body.name === "string") updates.name = body.name;
    if (isSuperAdmin && Array.isArray(body.teamIds)) updates.teamIds = body.teamIds;
    if (typeof body.notifyPush === "boolean") updates.notifyPush = body.notifyPush;
    if (typeof body.notifyEmail === "boolean") updates.notifyEmail = body.notifyEmail;
    if (typeof body.notifySms === "boolean") updates.notifySms = body.notifySms;

    if (updates.title !== undefined || updates.firstName !== undefined || updates.lastName !== undefined) {
      const data = targetSnap.data() ?? {};
      const title = (updates.title as string) != null && (updates.title as string) !== "" ? (updates.title as string) : (data.title != null ? data.title : "");
      const firstName = (updates.firstName as string) != null && (updates.firstName as string) !== "" ? (updates.firstName as string) : (data.firstName != null ? data.firstName : "");
      const lastName = (updates.lastName as string) != null && (updates.lastName as string) !== "" ? (updates.lastName as string) : (data.lastName != null ? data.lastName : "");
      updates.name = [title, firstName, lastName].filter(Boolean).join(" ") || data.email || "";
    }

    await targetRef.update(updates);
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
      return NextResponse.json({ error: "Only Super Admin can delete members" }, { status: 403 });
    }
    const { id } = await params;
    await db.collection("members").doc(id).delete();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
