import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";
import { sendMessages } from "@/lib/message-sender";

export async function POST(req: NextRequest) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    const role = me.role;
    const myId = me.id;
    if (role !== "super_admin" && role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json();
    const templateId = body.templateId;
    const eventId = typeof body.eventId === "string" ? body.eventId.trim() : null;
    const audienceType = body.audienceType;
    const audienceId = body.audienceId;
    const audienceIds = Array.isArray(body.audienceIds) ? body.audienceIds.filter((id: unknown) => typeof id === "string").map((id: string) => id.trim()) : undefined;
    const bodyOverride = typeof body.bodyOverride === "string" ? body.bodyOverride : undefined;
    const subjectOverride = typeof body.subjectOverride === "string" ? body.subjectOverride : undefined;
    const rawChannels = Array.isArray(body.channels) ? body.channels : (typeof body.channel === "string" ? [body.channel] : []);
    const channels = rawChannels.filter((c: string): c is "email" | "sms" | "whatsapp" | "push" =>
      ["email", "sms", "whatsapp", "push"].includes(c)
    );

    if (!templateId || !["individual", "sub_team", "entire_team"].includes(audienceType)) {
      return NextResponse.json({ error: "Invalid templateId or audienceType" }, { status: 400 });
    }
    if (channels.length === 0) {
      return NextResponse.json({ error: "Select at least one channel (email, sms, push, or whatsapp)" }, { status: 400 });
    }

    // Compute sender display name for {{YourName}} placeholder
    const meData = me.data;
    const senderName =
      (meData.name != null && String(meData.name).trim()) ||
      [meData.title, meData.firstName, meData.lastName].filter(Boolean).join(" ") ||
      meData.email ||
      "";

    // Check permissions for sub_team audience
    if (audienceType === "sub_team" && audienceId) {
      const teamSnap = await db.collection("teams").doc(audienceId).get();
      if (!teamSnap.exists) return NextResponse.json({ error: "Team not found" }, { status: 400 });
      if (role === "admin") {
        const team = teamSnap.data();
        if (team?.leaderId !== myId && team?.leader2Id !== myId) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 });
        }
      }
    }

    // Use the shared send function
    const result = await sendMessages({
      templateId,
      eventId: eventId || null,
      audienceType,
      audienceId: audienceId || undefined,
      audienceIds: audienceIds?.length ? audienceIds : undefined,
      bodyOverride,
      subjectOverride,
      channels,
      senderId: myId,
      senderName,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error || "Failed to send messages",
          message: result.message,
          sent: result.sent,
          failed: result.failed,
          recipientCount: result.recipientCount,
        },
        { status: 400 }
      );
    }

    // Record the message in Firestore
    const now = Date.now();
    await db.collection("messages").add({
      templateId,
      audienceType,
      audienceId: audienceId != null ? audienceId : null,
      channels,
      recipientIds: result.recipientIds || [],
      sentAt: now,
      createdBy: myId,
    });

    return NextResponse.json({
      ok: true,
      message: result.message || "Messages sent",
      recipientCount: result.recipientCount,
      sent: result.sent,
      failed: result.failed,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
