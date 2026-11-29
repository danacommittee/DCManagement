import { NextRequest, NextResponse } from "next/server";
import type { DecodedIdToken } from "firebase-admin/auth";
import type { DocumentData, DocumentReference } from "firebase-admin/firestore";
import { authAdmin, db } from "@/lib/firebase-admin";

export type Role = "member" | "admin" | "super_admin";

/** Normalize a stored role ("Admin", "super admin", …) to one of the three known roles. */
export function normalizeRole(raw: unknown): Role {
  if (typeof raw !== "string") return "member";
  const r = raw.trim().toLowerCase().replace(/\s+/g, "_");
  return r === "admin" || r === "super_admin" ? r : "member";
}

export type CurrentMember = {
  id: string;
  ref: DocumentReference;
  data: DocumentData;
  role: Role;
  email: string;
  decoded: DecodedIdToken;
};

type AuthResult = { me: CurrentMember; error?: undefined } | { me?: undefined; error: NextResponse };

function bearerToken(req: NextRequest): string | null {
  const header = req.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

/**
 * Verify the Firebase ID token on the request and look up the signed-in member.
 * Only verified Google sign-ins are accepted, so enabling another Firebase sign-in method
 * can't be used to claim someone else's email address.
 * Pass `roles` to also require one of those roles.
 */
export async function requireMember(req: NextRequest, roles?: Role[]): Promise<AuthResult> {
  const token = bearerToken(req);
  if (!token) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };

  let decoded: DecodedIdToken;
  try {
    decoded = await authAdmin.verifyIdToken(token);
  } catch {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const email = decoded.email?.toLowerCase();
  const provider = decoded.firebase?.sign_in_provider;
  if (!email || decoded.email_verified !== true || provider !== "google.com") {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  const snap = await db.collection("members").where("email", "==", email).limit(1).get();
  if (snap.empty) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };

  const doc = snap.docs[0];
  const data = doc.data();
  const role = normalizeRole(data.role);
  if (roles && !roles.includes(role)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { me: { id: doc.id, ref: doc.ref, data, role, email, decoded } };
}

/** Verify the token only (no member lookup), with the same Google/verified-email rules. */
export async function requireVerifiedToken(
  req: NextRequest
): Promise<{ decoded: DecodedIdToken; email: string; error?: undefined } | { error: NextResponse }> {
  const token = bearerToken(req);
  if (!token) return { error: NextResponse.json({ error: "Unauthorized", code: "NO_TOKEN" }, { status: 401 }) };
  let decoded: DecodedIdToken;
  try {
    decoded = await authAdmin.verifyIdToken(token);
  } catch {
    return { error: NextResponse.json({ error: "Unauthorized", code: "INVALID_TOKEN" }, { status: 401 }) };
  }
  const email = decoded.email?.toLowerCase();
  if (!email || decoded.email_verified !== true || decoded.firebase?.sign_in_provider !== "google.com") {
    return { error: NextResponse.json({ error: "Sign in with a verified Google account." }, { status: 403 }) };
  }
  return { decoded, email };
}

/**
 * Check a cron request. Fails closed: if CRON_SECRET is not set, requests are rejected
 * (except in local development).
 */
export function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV === "development";
  return (
    req.headers.get("Authorization") === `Bearer ${secret}` ||
    req.headers.get("x-vercel-cron-secret") === secret
  );
}
