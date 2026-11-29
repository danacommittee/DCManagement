import { NextRequest, NextResponse } from "next/server";
import { todayInAppTz } from "@/lib/dates";
import { findAttendanceDoc } from "@/lib/attendance";
import { db } from "@/lib/firebase-admin";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = typeof body.token === "string" ? body.token : "";
    const teamId = typeof body.teamId === "string" ? body.teamId : "";
    const today = todayInAppTz();
    const date = typeof body.date === "string" && body.date ? body.date.slice(0, 10) : today;

    if (!token || !teamId) {
      return NextResponse.json({ error: "token and teamId required" }, { status: 400 });
    }

    const linksSnap = await db.collection("attendance_links").where("secret", "==", token).limit(5).get();
    const linkDoc = linksSnap.docs.find((d) => d.data().teamId === teamId);
    if (!linkDoc) {
      return NextResponse.json({ error: "Invalid or expired link" }, { status: 403 });
    }
    const link = linkDoc.data();
    if (link.expiresAt < Date.now()) {
      return NextResponse.json({ error: "Link has expired" }, { status: 403 });
    }

    // A link may only record attendance for days it was valid: from the day it was created up to today.
    const linkStart = typeof link.createdAt === "number" ? todayInAppTz(link.createdAt) : today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < linkStart) {
      return NextResponse.json({ error: "This link can't record attendance for that date" }, { status: 403 });
    }

    const teamSnap = await db.collection("teams").doc(teamId).get();
    if (!teamSnap.exists) return NextResponse.json({ error: "Team not found" }, { status: 400 });

    // Only accept IDs of people actually on this team.
    const teamMemberIds = new Set<string>(
      Array.isArray(teamSnap.data()?.memberIds) ? (teamSnap.data()!.memberIds as string[]) : []
    );
    const onTeam = (ids: unknown) =>
      Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === "string" && teamMemberIds.has(id)))] : [];
    const presentIds = onTeam(body.presentIds);
    const presentSet = new Set(presentIds);
    const absentIds = onTeam(body.absentIds).filter((id) => !presentSet.has(id));

    const existing = await findAttendanceDoc(teamId, date, null);
    const now = Date.now();
    if (existing) {
      await existing.ref.update({
        presentIds,
        absentIds,
        submittedBy: "link",
        updatedAt: now,
      });
      return NextResponse.json({ ok: true, id: existing.id });
    }
    const ref = await db.collection("attendance").add({
      teamId,
      date,
      eventId: null,
      submittedBy: "link",
      presentIds,
      absentIds,
      createdAt: now,
      updatedAt: now,
    });
    return NextResponse.json({ ok: true, id: ref.id });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const token = searchParams.get("token");
  const teamId = searchParams.get("teamId");
  if (!token || !teamId) {
    return NextResponse.json({ error: "token and teamId required" }, { status: 400 });
  }
  try {
    const linksSnap = await db.collection("attendance_links").where("secret", "==", token).limit(5).get();
    const linkDoc = linksSnap.docs.find((d) => d.data().teamId === teamId);
    if (!linkDoc) {
      return NextResponse.json({ error: "Invalid or expired link" }, { status: 403 });
    }
    const link = linkDoc.data();
    if (link.expiresAt < Date.now()) {
      return NextResponse.json({ error: "Link has expired" }, { status: 403 });
    }
    const teamSnap = await db.collection("teams").doc(teamId).get();
    if (!teamSnap.exists) return NextResponse.json({ error: "Team not found" }, { status: 404 });
    const team = teamSnap.data();
    const memberIds = Array.isArray(team?.memberIds) ? (team.memberIds as string[]) : [];
    // Load only this team's members (public endpoint: don't read or return anyone else).
    const memberDocs = memberIds.length > 0 ? await db.getAll(...memberIds.map((id) => db.collection("members").doc(id))) : [];
    const members = memberDocs
      .filter((d) => d.exists)
      .map((d) => {
        const x = d.data()!;
        const computedName = [x.title, x.firstName, x.lastName].filter(Boolean).join(" ") || d.id;
        const name = x.name != null ? x.name : computedName;
        return { id: d.id, name };
      });
    return NextResponse.json({ teamName: team?.name, members, date: todayInAppTz() });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
