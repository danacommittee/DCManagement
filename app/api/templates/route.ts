import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";

export async function GET(req: NextRequest) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  try {
    const snap = await db.collection("templates").orderBy("createdAt", "desc").get();
    const templates = snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        name: x.name,
        body: x.body,
        category: x.category != null ? x.category : "custom",
        createdAt: x.createdAt,
        updatedAt: x.updatedAt,
      };
    });
    return NextResponse.json({ templates });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    const role = me.role;
    if (role !== "super_admin" && role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const bodyText = typeof body.body === "string" ? body.body : "";
    const category = ["daily", "weekly", "special_event", "custom"].includes(body.category) ? body.category : "custom";
    if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });

    const now = Date.now();
    const ref = await db.collection("templates").add({
      name,
      body: bodyText,
      category,
      createdAt: now,
      updatedAt: now,
    });
    return NextResponse.json({ id: ref.id, name, category });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
