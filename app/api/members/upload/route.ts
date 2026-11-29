import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";
import { toE164 } from "@/lib/phone";

type Role = "member" | "admin" | "super_admin";

/** Parse a single CSV line; supports quoted fields and tab or comma separator */
function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  const sep = line.includes("\t") ? "\t" : ",";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (inQuotes) {
      current += c;
    } else if (c === sep) {
      result.push(current.trim());
      current = "";
    } else {
      current += c;
    }
  }
  result.push(current.trim());
  return result;
}

type CsvRow = {
  email: string;
  /** Only fields whose column exists in the file are set; missing columns leave existing data alone. */
  fields: Partial<{ title: string; firstName: string; lastName: string; itsNumber: string; phone: string }>;
  /** null when the file has no Role column or the cell is blank: keep the member's current role. */
  role: Role | null;
};

function parseRole(raw: string): Role | null {
  const r = raw.trim().toLowerCase().replace(/\s+/g, "_");
  if (!r) return null;
  if (r === "super_admin" || r === "superadmin") return "super_admin";
  if (r === "admin") return "admin";
  return "member";
}

function parseCSV(text: string): CsvRow[] {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = parseCSVLine(lines[0]).map((h) => h.toLowerCase().trim());
  const getIdx = (names: string[]) =>
    headers.findIndex((h) => h !== "" && names.some((n) => h === n || h.includes(n)));
  const titleIdx = getIdx(["title"]);
  const firstIdx = getIdx(["first name", "firstname", "first"]);
  const lastIdx = getIdx(["last name", "lastname", "last"]);
  const itsIdx = getIdx(["its number", "itsnumber", "its"]);
  const phoneIdx = getIdx(["phone number", "phone"]);
  const emailIdx = getIdx(["email"]);
  const roleIdx = getIdx(["role"]);
  if (emailIdx < 0) return [];

  // Last row wins when the same email appears more than once.
  const byEmail = new Map<string, CsvRow>();
  for (let i = 1; i < lines.length; i++) {
    const parts = parseCSVLine(lines[i]);
    const get = (idx: number) => (idx >= 0 && parts[idx] !== undefined ? String(parts[idx]).trim() : "");
    const email = get(emailIdx).toLowerCase();
    if (!email) continue;
    const fields: CsvRow["fields"] = {};
    if (titleIdx >= 0) fields.title = get(titleIdx);
    if (firstIdx >= 0) fields.firstName = get(firstIdx);
    if (lastIdx >= 0) fields.lastName = get(lastIdx);
    if (itsIdx >= 0) fields.itsNumber = get(itsIdx);
    if (phoneIdx >= 0) {
      const raw = get(phoneIdx);
      fields.phone = raw ? toE164(raw) ?? raw : "";
    }
    byEmail.set(email, { email, fields, role: roleIdx >= 0 ? parseRole(get(roleIdx)) : null });
  }
  return [...byEmail.values()];
}

const BATCH_LIMIT = 400; // Firestore allows 500 writes per batch

export async function POST(req: NextRequest) {
  const authResult = await requireMember(req, ["super_admin"]);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) return NextResponse.json({ error: "No file" }, { status: 400 });
    const text = await file.text();
    const rows = parseCSV(text);
    if (rows.length === 0) return NextResponse.json({ error: "No valid rows (need Email; other fields optional). Columns: Title, First name, Last name, ITS Number, Phone number, Email, Role" }, { status: 400 });

    // One read of all members instead of one query per row.
    const allSnap = await db.collection("members").get();
    const existingByEmail = new Map(
      allSnap.docs
        .filter((d) => typeof d.data().email === "string")
        .map((d) => [String(d.data().email).toLowerCase(), d] as const)
    );

    const now = Date.now();
    let batch = db.batch();
    let pending = 0;
    let created = 0;
    let updated = 0;
    for (const row of rows) {
      const existing = existingByEmail.get(row.email);
      const prev = existing?.data() ?? {};
      const merged = {
        title: row.fields.title ?? prev.title ?? "",
        firstName: row.fields.firstName ?? prev.firstName ?? "",
        lastName: row.fields.lastName ?? prev.lastName ?? "",
      };
      const name = [merged.title, merged.firstName, merged.lastName].filter(Boolean).join(" ") || row.email;
      const updates: Record<string, unknown> = { ...row.fields, email: row.email, name, updatedAt: now };
      // Never change the uploader's own role from a CSV (avoids locking yourself out).
      if (row.role && existing?.id !== me.id) updates.role = row.role;

      if (existing) {
        batch.update(existing.ref, updates);
        updated++;
      } else {
        batch.set(db.collection("members").doc(), {
          title: "",
          firstName: "",
          lastName: "",
          itsNumber: "",
          phone: "",
          role: "member",
          teamIds: [],
          createdAt: now,
          ...updates,
        });
        created++;
      }
      if (++pending >= BATCH_LIMIT) {
        await batch.commit();
        batch = db.batch();
        pending = 0;
      }
    }
    if (pending > 0) await batch.commit();
    return NextResponse.json({ ok: true, count: rows.length, created, updated });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
