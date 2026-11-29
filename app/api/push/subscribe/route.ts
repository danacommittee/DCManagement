import { NextRequest, NextResponse } from "next/server";
import { requireMember } from "@/lib/auth-server";
import { saveSubscription, isPushConfigured } from "@/lib/push";

export async function POST(req: NextRequest) {
  if (!isPushConfigured()) {
    return NextResponse.json({ error: "Push notifications are not configured" }, { status: 503 });
  }
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    const userId = me.id;

    const body = await req.json();
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    const keys = body.keys && typeof body.keys === "object" ? body.keys : null;
    const p256dh = keys?.p256dh && typeof keys.p256dh === "string" ? keys.p256dh : "";
    const auth = keys?.auth && typeof keys.auth === "string" ? keys.auth : "";
    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json({ error: "Invalid subscription: endpoint and keys.p256dh, keys.auth required" }, { status: 400 });
    }

    const userAgent = req.headers.get("user-agent") ?? undefined;
    await saveSubscription(userId, { endpoint, keys: { p256dh, auth } }, userAgent);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
