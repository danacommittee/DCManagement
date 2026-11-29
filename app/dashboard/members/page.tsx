"use client";

import { today } from "@/lib/dates";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { auth } from "@/lib/firebase";
import { getAuthHeaders } from "@/lib/api";
import { ConfirmDialog } from "@/components/ConfirmDialog";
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
        console.error("Failed to update member", await res.text());
        return;
      }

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
    if (!canManage || !confirm("Delete this member?")) return;
    setDeleting(id);
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/members/${id}`, { method: "DELETE", headers });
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
    if (!canManage || selectedIds.size === 0 || !confirm(`Delete ${selectedIds.size} selected member(s)?`)) return;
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
    return (
      <div>
        <h1 className="mb-4 text-2xl font-semibold text-stone-900 dark:text-white">Members</h1>
        <p className="text-stone-500">You do not have access to this page.</p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold text-stone-900 dark:text-white">Members</h1>

      {canManage && (
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowAddForm(!showAddForm)}
            className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
          >
            {showAddForm ? "Cancel" : "Add member"}
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Export CSV
          </button>
          {selectedIds.size > 0 && (
            <>
              <select
                value={bulkTeamId}
                onChange={(e) => setBulkTeamId(e.target.value)}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800 dark:text-white"
              >
                <option value="">Select team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={bulkAddToTeam}
                disabled={!bulkTeamId || bulkAction !== null}
                className="rounded-lg border border-amber-500 px-4 py-2 text-sm font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50 dark:text-amber-400 dark:hover:bg-amber-900/20"
              >
                {bulkAction === "add" ? "Adding…" : "Add to team"}
              </button>
              <button
                type="button"
                onClick={bulkRemoveFromTeam}
                disabled={!bulkTeamId || bulkAction !== null}
                className="rounded-lg border border-stone-400 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-500 dark:text-stone-300 dark:hover:bg-stone-700"
              >
                {bulkAction === "remove" ? "Removing…" : "Remove from team"}
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                className="rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100 dark:border-red-700 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/40"
              >
                Delete selected ({selectedIds.size})
              </button>
            </>
          )}
          <button
            type="button"
            onClick={deleteAll}
            className="rounded-lg border border-red-400 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:border-red-400 dark:hover:bg-red-900/20"
          >
            Delete all members
          </button>
        </div>
      )}

      {canManage && showAddForm && (
        <div className="mb-6 rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-700 dark:bg-stone-800">
          <h2 className="mb-3 font-medium text-stone-900 dark:text-white">Add member</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">Title</label>
              <select
                value={addForm.title}
                onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
              >
                {TITLES.map((t) => (
                  <option key={t || "blank"} value={t}>{t || "—"}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">First name *</label>
              <input
                type="text"
                value={addForm.firstName}
                onChange={(e) => setAddForm((f) => ({ ...f, firstName: e.target.value }))}
                className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">Last name *</label>
              <input
                type="text"
                value={addForm.lastName}
                onChange={(e) => setAddForm((f) => ({ ...f, lastName: e.target.value }))}
                className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">ITS Number</label>
              <input
                type="text"
                value={addForm.itsNumber}
                onChange={(e) => setAddForm((f) => ({ ...f, itsNumber: e.target.value }))}
                className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">Phone *</label>
              <input
                type="text"
                value={addForm.phone}
                onChange={(e) => setAddForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="e.g. 1 (832) 309-5252"
                className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">Email *</label>
              <input
                type="email"
                value={addForm.email}
                onChange={(e) => setAddForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">Role</label>
              <select
                value={addForm.role}
                onChange={(e) => setAddForm((f) => ({ ...f, role: e.target.value as Role }))}
                className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
              >
                <option value="member">member</option>
                <option value="admin">admin</option>
                <option value="super_admin">super_admin</option>
              </select>
            </div>
          </div>
          {addError && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{addError}</p>}
          <button
            type="button"
            onClick={submitAdd}
            disabled={adding}
            className="mt-3 rounded bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {adding ? "Adding..." : "Add member"}
          </button>
        </div>
      )}

      {canManage && (
        <div className="mb-4">
          <label className="mb-2 block text-sm font-medium text-stone-700 dark:text-stone-300">
            Upload CSV: Title, First name, Last name, ITS Number, Phone number, Email, Role
          </label>
          <input
            type="file"
            accept=".csv"
            onChange={onFileChange}
            disabled={uploading}
            className="block w-full max-w-xs text-sm text-stone-600 file:mr-4 file:rounded file:border-0 file:bg-stone-200 file:px-4 file:py-2 file:text-sm file:font-medium file:text-stone-800 dark:file:bg-stone-600 dark:file:text-white"
          />
          {uploadError && <p className="mt-2 text-sm text-red-600">{uploadError}</p>}
          {uploading && <p className="mt-2 text-sm text-stone-500">Uploading...</p>}
        </div>
      )}

      {loading ? (
        <p className="text-stone-500">Loading...</p>
      ) : (
        <div className="space-y-4">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, email, phone, ITS number, role..."
                className="w-full max-w-md rounded-lg border border-stone-300 px-4 py-2.5 text-sm placeholder:text-stone-400 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500 dark:border-stone-600 dark:bg-stone-700 dark:text-white dark:placeholder:text-stone-500"
              />
              {searchQuery.trim() && (
                <p className="mt-1.5 text-sm text-stone-500 dark:text-stone-400">
                  Showing {filteredMembers.length} of {members.length} members
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-stone-500 dark:text-stone-400">Sort by</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded border border-stone-300 px-2 py-1 text-xs dark:border-stone-600 dark:bg-stone-800 dark:text-white"
              >
                <option value="name-asc">Name (A–Z)</option>
                <option value="name-desc">Name (Z–A)</option>
                <option value="role">Role</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-800">
            <table className="min-w-full divide-y divide-stone-200 dark:divide-stone-600">
            <thead className="bg-stone-50 dark:bg-stone-700/50">
              <tr>
                {canManage && (
                  <th className="whitespace-nowrap px-3 py-3 text-left">
                    <input
                      type="checkbox"
                      checked={filteredMembers.length > 0 && filteredMembers.every((m) => selectedIds.has(m.id))}
                      onChange={toggleSelectAll}
                      className="rounded border-stone-300"
                    />
                  </th>
                )}
                <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">Title</th>
                <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">First name</th>
                <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">Last name</th>
                <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">ITS Number</th>
                <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">Phone</th>
                <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">Email</th>
                <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">Role</th>
                {canManage && <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium uppercase text-stone-500 dark:text-stone-400">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-stone-600">
              {sortedMembers.map((m) => (
                <tr key={m.id} className="text-stone-700 dark:text-stone-300">
                  {canManage && (
                    <td className="whitespace-nowrap px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(m.id)}
                        onChange={() => toggleSelect(m.id)}
                        className="rounded border-stone-300"
                      />
                    </td>
                  )}
                  {editingId === m.id ? (
                    <>
                      <td className="whitespace-nowrap px-4 py-2">
                        <select
                          value={editForm.title != null ? editForm.title : ""}
                          onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                          className="w-full rounded border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        >
                          {TITLES.map((t) => (
                            <option key={t || "blank"} value={t}>{t || "—"}</option>
                          ))}
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <input
                          type="text"
                          value={editForm.firstName != null ? editForm.firstName : ""}
                          onChange={(e) => setEditForm((f) => ({ ...f, firstName: e.target.value }))}
                          className="w-full rounded border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <input
                          type="text"
                          value={editForm.lastName != null ? editForm.lastName : ""}
                          onChange={(e) => setEditForm((f) => ({ ...f, lastName: e.target.value }))}
                          className="w-full rounded border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <input
                          type="text"
                          value={editForm.itsNumber != null ? editForm.itsNumber : ""}
                          onChange={(e) => setEditForm((f) => ({ ...f, itsNumber: e.target.value }))}
                          className="w-full rounded border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <input
                          type="text"
                          value={editForm.phone != null ? editForm.phone : ""}
                          onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                          className="w-full rounded border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <input
                          type="email"
                          value={editForm.email != null ? editForm.email : m.email}
                          onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                          className="w-full rounded border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <select
                          value={editForm.role != null ? editForm.role : "member"}
                          onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value as Role }))}
                          className="w-full rounded border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        >
                          <option value="member">member</option>
                          <option value="admin">admin</option>
                          <option value="super_admin">super_admin</option>
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <button type="button" onClick={saveEdit} className="mr-2 text-amber-600 hover:underline dark:text-amber-400">Save</button>
                        <button type="button" onClick={() => { setEditingId(null); setEditForm({}); }} className="text-stone-500 hover:underline">Cancel</button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="whitespace-nowrap px-4 py-3 text-sm">{m.title != null ? m.title : ""}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm">{m.firstName != null ? m.firstName : ""}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm">{m.lastName != null ? m.lastName : ""}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm">{m.itsNumber != null ? m.itsNumber : ""}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm">{m.phone != null ? m.phone : ""}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm">{m.email}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm">{m.role}</td>
                      {canManage && (
                        <td className="whitespace-nowrap px-4 py-3 text-sm">
                          <button type="button" onClick={() => startEdit(m)} className="mr-2 text-amber-600 hover:underline dark:text-amber-400">Edit</button>
                          <button
                            type="button"
                            onClick={() => deleteOne(m.id)}
                            disabled={deleting === m.id}
                            className="text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                          >
                            {deleting === m.id ? "..." : "Delete"}
                          </button>
                        </td>
                      )}
                    </>
                  )}
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={showDeleteAllConfirm}
        title="Delete All Members"
        message="Are you sure you want to delete ALL members? This action cannot be undone and will remove all member data from the system."
        confirmLabel="Delete All"
        cancelLabel="Cancel"
        onConfirm={confirmDeleteAll}
        onCancel={() => setShowDeleteAllConfirm(false)}
        variant="danger"
      />
    </div>
  );
}
