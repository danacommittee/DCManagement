"use client";

import { today } from "@/lib/dates";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { auth } from "@/lib/firebase";
import { getAuthHeaders } from "@/lib/api";
import { formatPhone } from "@/lib/phone";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button, EmptyState, Field, PageHeader, Select, SkeletonRows, TextInput } from "@/components/ui";
import type { Member } from "@/types";
import type { Role } from "@/types";
import type { Team } from "@/types";

const TITLES = ["", "Mulla", "Shaikh", "Bhai", "Bhen"];

export default function MembersPage() {
  const { profile, signOut } = useAuth();
  const router = useRouter();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<Member>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState({
    title: "",
    firstName: "",
    lastName: "",
    itsNumber: "",
    phone: "",
    email: "",
    role: "member" as Role,
  });
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [showDeleteAllConfirm, setShowDeleteAllConfirm] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<"name-asc" | "name-desc" | "role">("name-asc");
  const [teams, setTeams] = useState<Team[]>([]);
  const [bulkTeamId, setBulkTeamId] = useState("");
  const [bulkAction, setBulkAction] = useState<"add" | "remove" | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [uploadNote, setUploadNote] = useState<string | null>(null);

  const canManage = profile?.role === "super_admin";

  const searchLower = searchQuery.trim().toLowerCase();
  const filteredMembers = searchLower
    ? members.filter(
        (m) =>
          (m.name && m.name.toLowerCase().includes(searchLower)) ||
          (m.firstName && m.firstName.toLowerCase().includes(searchLower)) ||
          (m.lastName && m.lastName.toLowerCase().includes(searchLower)) ||
          (m.email && m.email.toLowerCase().includes(searchLower)) ||
          (m.phone && m.phone.toLowerCase().includes(searchLower)) ||
          (m.itsNumber && m.itsNumber.toLowerCase().includes(searchLower)) ||
          (m.role && m.role.toLowerCase().includes(searchLower)) ||
          (m.title && m.title.toLowerCase().includes(searchLower))
      )
    : members;

  const getDisplayName = (m: Member) => {
    if (m.name && m.name.trim()) return m.name.trim();
    const full = `${m.firstName || ""} ${m.lastName || ""}`.trim();
    if (full) return full;
    return m.email || "";
  };

  const sortedMembers = [...filteredMembers].sort((a, b) => {
    if (sortBy === "role") {
      if (a.role !== b.role) return a.role.localeCompare(b.role);
      return getDisplayName(a).localeCompare(getDisplayName(b));
    }
    const an = getDisplayName(a).toLowerCase();
    const bn = getDisplayName(b).toLowerCase();
    return sortBy === "name-desc" ? bn.localeCompare(an) : an.localeCompare(bn);
  });

  const fetchMembers = async () => {
    const headers = await getAuthHeaders();
    const res = await fetch("/api/members", { headers });
    if (res.ok) {
      const data = await res.json();
      setMembers(data.members);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (profile?.role === "member") {
      setLoading(false);
      return;
    }
    const run = async () => {
      const headers = await getAuthHeaders();
      const [membersRes, teamsRes] = await Promise.all([
        fetch("/api/members", { headers }),
        canManage ? fetch("/api/teams", { headers }) : Promise.resolve(null),
      ]);
      if (membersRes.ok) {
        const data = await membersRes.json();
        setMembers(data.members);
      }
      if (teamsRes?.ok) {
        const data = await teamsRes.json();
        setTeams(data.teams ?? []);
      }
      setLoading(false);
    };
    run();
  }, [profile?.role, canManage]);

  const exportCsv = () => {
    const headers = ["name", "email", "phone", "itsNumber", "title", "role"];
    const rows = sortedMembers.map((m) => {
      const name = getDisplayName(m);
      return [name, m.email ?? "", m.phone ?? "", m.itsNumber ?? "", m.title ?? "", m.role ?? ""].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `members-${today()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const bulkAddToTeam = async () => {
    if (!bulkTeamId || selectedIds.size === 0 || !canManage) return;
    const team = teams.find((t) => t.id === bulkTeamId);
    if (!team) return;
    const current = new Set(team.memberIds ?? []);
    selectedIds.forEach((id) => current.add(id));
    setBulkAction("add");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/teams/${bulkTeamId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ memberIds: Array.from(current) }),
      });
      if (res.ok) {
        await fetchMembers();
        const tr = await getAuthHeaders().then((h) => fetch("/api/teams", { headers: h }));
        if (tr.ok) {
          const data = await tr.json();
          setTeams(data.teams ?? []);
        }
        setSelectedIds(new Set());
        setBulkTeamId("");
      }
    } finally {
      setBulkAction(null);
    }
  };

  const bulkRemoveFromTeam = async () => {
    if (!bulkTeamId || selectedIds.size === 0 || !canManage) return;
    const team = teams.find((t) => t.id === bulkTeamId);
    if (!team) return;
    const current = new Set(team.memberIds ?? []);
    selectedIds.forEach((id) => current.delete(id));
    setBulkAction("remove");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/teams/${bulkTeamId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ memberIds: Array.from(current) }),
      });
      if (res.ok) {
        await fetchMembers();
        const tr = await getAuthHeaders().then((h) => fetch("/api/teams", { headers: h }));
        if (tr.ok) {
          const data = await tr.json();
          setTeams(data.teams ?? []);
        }
        setSelectedIds(new Set());
        setBulkTeamId("");
      }
    } finally {
      setBulkAction(null);
    }
  };

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canManage) return;
    setUploadError(null);
    setUploading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not signed in");
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/members/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setUploadNote(
        typeof data.created === "number"
          ? `Imported ${data.count} rows: ${data.created} added, ${data.updated} updated.`
          : `Imported ${data.count ?? ""} rows.`
      );
      await fetchMembers();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const submitAdd = async () => {
    const hasName = (addForm.firstName || "").trim() || (addForm.lastName || "").trim();
    if (!hasName) {
      setAddError("First name or last name is required");
      return;
    }
    if (!(addForm.phone || "").trim()) {
      setAddError("Phone number is required");
      return;
    }
    if (!addForm.email.trim()) {
      setAddError("Email is required");
      return;
    }
    setAddError(null);
    setAdding(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/members", {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: addForm.title.trim(),
          firstName: addForm.firstName.trim(),
          lastName: addForm.lastName.trim(),
          itsNumber: addForm.itsNumber.trim(),
          phone: addForm.phone.trim(),
          email: addForm.email.trim().toLowerCase(),
          role: addForm.role,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to add member");
      setShowAddForm(false);
      setAddForm({ title: "", firstName: "", lastName: "", itsNumber: "", phone: "", email: "", role: "member" });
      await fetchMembers();
    } catch (e) {
      setAddError(e instanceof Error ? e.message : "Failed to add");
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (m: Member) => {
    setEditingId(m.id);
    setEditError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    setEditForm({
      title: m.title != null ? m.title : "",
      firstName: m.firstName != null ? m.firstName : "",
      lastName: m.lastName != null ? m.lastName : "",
      itsNumber: m.itsNumber != null ? m.itsNumber : "",
      phone: m.phone != null ? m.phone : "",
      email: m.email ?? "",
      role: m.role,
    });
  };

  const saveEdit = async () => {
    if (!editingId) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/members/${editingId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(editForm),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setEditError(err.error || "Changes weren't saved. Try again.");
        return;
      }
      setEditError(null);

      // If the current user changed their own role, sign them out so permissions refresh
      if (profile && editingId === profile.id && editForm.role && editForm.role !== profile.role) {
        await signOut();
        router.replace("/login");
        return;
      }

      await fetchMembers();
      setEditingId(null);
      setEditForm({});
    } catch (e) {
      console.error(e);
    }
  };

  const deleteOne = async (id: string) => {
    const who = members.find((x) => x.id === id);
    if (!canManage || !confirm(`Delete ${who ? getDisplayName(who) : "this member"}? This can't be undone.`)) return;
    setDeleting(id);
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/members/${id}`, { method: "DELETE", headers });
      if (editingId === id) {
        setEditingId(null);
        setEditForm({});
      }
      await fetchMembers();
      setSelectedIds((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    } catch (e) {
      console.error(e);
    } finally {
      setDeleting(null);
    }
  };

  const deleteSelected = async () => {
    if (!canManage || selectedIds.size === 0 || !confirm(`Delete ${selectedIds.size} ${selectedIds.size === 1 ? "member" : "members"}? This can't be undone.`)) return;
    try {
      const headers = await getAuthHeaders();
      await fetch("/api/members", {
        method: "DELETE",
        headers,
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      await fetchMembers();
      setSelectedIds(new Set());
    } catch (e) {
      console.error(e);
    }
  };

  const deleteAll = async () => {
    if (!canManage) return;
    setShowDeleteAllConfirm(true);
  };

  const confirmDeleteAll = async () => {
    if (!canManage) return;
    setShowDeleteAllConfirm(false);
    try {
      const headers = await getAuthHeaders();
      await fetch("/api/members/delete-all", { method: "POST", headers });
      await fetchMembers();
      setSelectedIds(new Set());
    } catch (e) {
      console.error(e);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (filteredMembers.length === 0) return;
    const filteredIds = new Set(filteredMembers.map((m) => m.id));
    const allFilteredSelected = filteredIds.size > 0 && [...filteredIds].every((id) => selectedIds.has(id));
    if (allFilteredSelected) {
      setSelectedIds((s) => {
        const next = new Set(s);
        filteredIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedIds((s) => {
        const next = new Set(s);
        filteredIds.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  if (profile?.role === "member") {
    return <EmptyState title="Members is for super admins" body="Ask a super admin if you need someone's details." />;
  }

  const roleName: Record<string, string> = { member: "Member", admin: "Team lead", super_admin: "Super admin" };
  const editing = editingId ? members.find((m) => m.id === editingId) ?? null : null;
  const allShownSelected = filteredMembers.length > 0 && filteredMembers.every((m) => selectedIds.has(m.id));

  const memberFields = (
    form: Partial<Member>,
    set: (f: (prev: Partial<Member>) => Partial<Member>) => void
  ) => (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Field label="Title">
        <Select value={form.title ?? ""} onChange={(e) => set((f) => ({ ...f, title: e.target.value }))}>
          {TITLES.map((t) => (
            <option key={t || "blank"} value={t}>
              {t || "None"}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="ITS number">
        <TextInput inputMode="numeric" value={form.itsNumber ?? ""} onChange={(e) => set((f) => ({ ...f, itsNumber: e.target.value }))} />
      </Field>
      <Field label="First name">
        <TextInput value={form.firstName ?? ""} onChange={(e) => set((f) => ({ ...f, firstName: e.target.value }))} />
      </Field>
      <Field label="Last name">
        <TextInput value={form.lastName ?? ""} onChange={(e) => set((f) => ({ ...f, lastName: e.target.value }))} />
      </Field>
      <Field label="Phone">
        <TextInput type="tel" value={form.phone ?? ""} placeholder="(832) 309-5252" onChange={(e) => set((f) => ({ ...f, phone: e.target.value }))} />
      </Field>
      <Field label="Email">
        <TextInput type="email" value={form.email ?? ""} placeholder="name@gmail.com" onChange={(e) => set((f) => ({ ...f, email: e.target.value }))} />
      </Field>
      <Field label="Role" className="col-span-2 lg:col-span-1">
        <Select value={form.role ?? "member"} onChange={(e) => set((f) => ({ ...f, role: e.target.value as Role }))}>
          <option value="member">Member</option>
          <option value="admin">Team lead</option>
          <option value="super_admin">Super admin</option>
        </Select>
      </Field>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Members"
        description={loading ? undefined : `${members.length} people`}
        actions={
          canManage && (
            <>
              <details className="relative">
                <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium text-foreground hover:bg-stone-100 dark:hover:bg-stone-800 [&::-webkit-details-marker]:hidden">
                  More
                </summary>
                <div className="absolute right-0 z-20 mt-2 w-60 rounded-xl border border-line bg-surface p-1 shadow-lg">
                  <button type="button" onClick={exportCsv} className="block w-full rounded-lg px-3 py-2.5 text-left text-[15px] text-foreground hover:bg-stone-100 dark:hover:bg-stone-800">
                    Download as CSV
                  </button>
                  <label className="block w-full cursor-pointer rounded-lg px-3 py-2.5 text-left text-[15px] text-foreground hover:bg-stone-100 dark:hover:bg-stone-800">
                    {uploading ? "Importing…" : "Import from CSV"}
                    <span className="block text-[13px] text-muted">Columns: Title, First name, Last name, ITS number, Phone, Email, Role</span>
                    <input type="file" accept=".csv" onChange={onFileChange} disabled={uploading} className="sr-only" />
                  </label>
                  <div className="my-1 border-t border-line" />
                  <button type="button" onClick={deleteAll} className="block w-full rounded-lg px-3 py-2.5 text-left text-[15px] text-absent hover:bg-absent-bg">
                    Delete all members
                  </button>
                </div>
              </details>
              <Button variant={showAddForm ? "secondary" : "primary"} onClick={() => setShowAddForm(!showAddForm)}>
                {showAddForm ? "Cancel" : "Add member"}
              </Button>
            </>
          )
        }
      />

      {uploadError && <p className="mb-4 rounded-lg bg-absent-bg px-4 py-3 text-[15px] text-absent">{uploadError}</p>}
      {uploadNote && <p className="mb-4 rounded-lg bg-present-bg px-4 py-3 text-[15px] text-present">{uploadNote}</p>}

      {canManage && showAddForm && (
        <section className="mb-6 rounded-xl border border-line bg-surface p-4 md:p-6">
          <h2 className="mb-4 text-[17px] font-semibold text-foreground">New member</h2>
          {memberFields(addForm, (f) => setAddForm((prev) => ({ ...prev, ...f(prev) }) as typeof prev))}
          {addError && <p className="mt-3 text-[13px] text-absent">{addError}</p>}
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={submitAdd} disabled={adding}>
              {adding ? "Adding…" : "Add member"}
            </Button>
          </div>
        </section>
      )}

      {canManage && editing && (
        <section className="mb-6 rounded-xl border border-primary bg-surface p-4 md:p-6">
          <h2 className="mb-4 text-[17px] font-semibold text-foreground">Edit {getDisplayName(editing)}</h2>
          {memberFields(editForm, (f) => setEditForm((prev) => f(prev)))}
          {editError && <p className="mt-3 text-[13px] text-absent">{editError}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={saveEdit}>
              Save changes
            </Button>
            <Button onClick={() => { setEditingId(null); setEditForm({}); }}>Cancel</Button>
            <Button variant="danger" className="ml-auto" onClick={() => deleteOne(editing.id)} disabled={deleting === editing.id}>
              {deleting === editing.id ? "Deleting…" : "Delete member"}
            </Button>
          </div>
        </section>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <TextInput
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search members"
          aria-label="Search by name, email, phone, or ITS number"
          className="max-w-md flex-1 basis-48"
        />
        <Select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort" className="w-auto!">
          <option value="name-asc">Name A to Z</option>
          <option value="name-desc">Name Z to A</option>
          <option value="role">Role</option>
        </Select>
        {searchQuery.trim() && (
          <p className="w-full text-[13px] text-muted">
            {filteredMembers.length} of {members.length} match
          </p>
        )}
      </div>

      {canManage && selectedIds.size > 0 && (
        <div className="sticky top-2 z-10 mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3 shadow-sm">
          <span className="text-[15px] font-medium text-foreground">{selectedIds.size} selected</span>
          <Select value={bulkTeamId} onChange={(e) => setBulkTeamId(e.target.value)} className="w-auto!" aria-label="Team">
            <option value="">Choose a team</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Button onClick={bulkAddToTeam} disabled={!bulkTeamId || bulkAction !== null}>
            {bulkAction === "add" ? "Adding…" : "Add to team"}
          </Button>
          <Button onClick={bulkRemoveFromTeam} disabled={!bulkTeamId || bulkAction !== null}>
            {bulkAction === "remove" ? "Removing…" : "Remove from team"}
          </Button>
          <Button variant="danger" onClick={deleteSelected}>
            Delete {selectedIds.size}
          </Button>
          <Button variant="ghost" onClick={() => setSelectedIds(new Set())} className="ml-auto">
            Clear
          </Button>
        </div>
      )}

      {loading ? (
        <SkeletonRows rows={8} />
      ) : members.length === 0 ? (
        <EmptyState
          title="No members yet"
          body={canManage ? "Add people one at a time, or import a CSV from the More menu." : undefined}
        />
      ) : sortedMembers.length === 0 ? (
        <EmptyState title={`No one matches "${searchQuery.trim()}"`} body="Try a first name, phone number, or ITS number." />
      ) : (
        <>
          {/* Phones: one row per person */}
          <ul className="overflow-hidden rounded-xl border border-line bg-surface md:hidden">
            {sortedMembers.map((m) => (
              <li key={m.id} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-b-0">
                {canManage && (
                  <input
                    type="checkbox"
                    checked={selectedIds.has(m.id)}
                    onChange={() => toggleSelect(m.id)}
                    aria-label={`Select ${getDisplayName(m)}`}
                    className="mt-1.5 h-5 w-5 shrink-0 rounded border-line"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium text-foreground">{getDisplayName(m)}</p>
                  <p className="text-[13px] text-muted">
                    {roleName[m.role] ?? m.role}
                    {m.itsNumber ? `, ITS ${m.itsNumber}` : ""}
                  </p>
                  {m.phone && (
                    <a href={`tel:${m.phone}`} className="mt-1 inline-block text-[15px] text-foreground underline decoration-line underline-offset-4 tabular-nums">
                      {formatPhone(m.phone)}
                    </a>
                  )}
                </div>
                {canManage && (
                  <Button variant="ghost" onClick={() => startEdit(m)} className="px-3">
                    Edit
                  </Button>
                )}
              </li>
            ))}
          </ul>

          {/* Tablets and up: table */}
          <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface md:block">
            <table className="min-w-full text-left text-[15px]">
              <thead className="border-b border-line text-[13px] text-muted">
                <tr>
                  {canManage && (
                    <th className="w-10 px-4 py-3">
                      <input type="checkbox" checked={allShownSelected} onChange={toggleSelectAll} aria-label="Select all shown" className="h-4 w-4 rounded border-line" />
                    </th>
                  )}
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Phone</th>
                  <th className="hidden px-4 py-3 font-medium lg:table-cell">Email</th>
                  <th className="hidden px-4 py-3 font-medium 2xl:table-cell">ITS number</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  {canManage && <th className="px-4 py-3"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {sortedMembers.map((m) => (
                  <tr key={m.id} className={`border-b border-line last:border-b-0 ${editingId === m.id ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}>
                    {canManage && (
                      <td className="px-4 py-3">
                        <input type="checkbox" checked={selectedIds.has(m.id)} onChange={() => toggleSelect(m.id)} aria-label={`Select ${getDisplayName(m)}`} className="h-4 w-4 rounded border-line" />
                      </td>
                    )}
                    <td className="whitespace-nowrap px-4 py-3 text-foreground">{getDisplayName(m)}</td>
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted">{formatPhone(m.phone)}</td>
                    <td className="hidden max-w-[16rem] truncate px-4 py-3 text-muted lg:table-cell">{m.email}</td>
                    <td className="hidden whitespace-nowrap px-4 py-3 tabular-nums text-muted 2xl:table-cell">{m.itsNumber}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{roleName[m.role] ?? m.role}</td>
                    {canManage && (
                      <td className="px-4 py-2 text-right">
                        <Button variant="ghost" onClick={() => startEdit(m)} className="px-3">
                          Edit
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ConfirmDialog
        open={showDeleteAllConfirm}
        title={`Delete all ${members.length} members?`}
        message="Everyone is removed from the committee list, their teams, and future messages. This can't be undone. Download a CSV first if you might need the list again."
        confirmLabel="Delete everyone"
        cancelLabel="Keep members"
        onConfirm={confirmDeleteAll}
        onCancel={() => setShowDeleteAllConfirm(false)}
        variant="danger"
        requireText="DELETE ALL"
      />
    </div>
  );
}
