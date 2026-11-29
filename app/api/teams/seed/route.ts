import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";
import { DEFAULT_REGULAR_TEAM_NAMES, WRAP_UP_DAY_NAMES } from "@/lib/default-teams";

/** POST /api/teams/seed – create default teams if missing (super_admin only). */
export async function POST(req: NextRequest) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    if (me.role !== "super_admin") {
      return NextResponse.json({ error: "Only Super Admin can seed teams" }, { status: 403 });
    }

    const existing = await db.collection("teams").get();
    const existingNames = new Set(existing.docs.map((d) => (d.data().name as string).toLowerCase().trim()));
    const now = Date.now();
    let created = 0;

    for (const name of DEFAULT_REGULAR_TEAM_NAMES) {
      const key = name.toLowerCase().trim();
      if (existingNames.has(key)) continue;
      await db.collection("teams").add({
        name,
        leaderId: null,
        leader2Id: null,
        memberIds: [],
        createdAt: now,
        updatedAt: now,
      });
      existingNames.add(key);
      created++;
    }
    for (const { dayOfWeek, name } of WRAP_UP_DAY_NAMES) {
      const key = name.toLowerCase().trim();
      if (existingNames.has(key)) continue;
      await db.collection("teams").add({
        name,
        leaderId: null,
        leader2Id: null,
        memberIds: [],
        dayOfWeek,
        isWrapUp: true,
        createdAt: now,
        updatedAt: now,
      });
      existingNames.add(key);
      created++;
    }

    return NextResponse.json({ ok: true, created });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
