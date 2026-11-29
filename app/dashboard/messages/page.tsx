"use client";

import { today } from "@/lib/dates";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { getAuthHeaders } from "@/lib/api";
import { Button, Field, PageHeader, Select, SkeletonRows, TextInput } from "@/components/ui";
import type { Template } from "@/types";
import type { Team } from "@/types";
import type { Member } from "@/types";
import type { ScheduledMessage } from "@/types";

/** Format date for datetime-local input in the user's local time (avoids Android hour reverting when using UTC). */
function toLocalDatetimeLocalString(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${y}-${mo}-${day}T${h}:${min}`;
}

/** Resolve only the placeholders we can fill from the form (event, team, sender). Leave {{Name}}, {{TeamMembers}}, {{TeamLeaders}}, {{TeamsList}} as-is so the server can replace them per recipient when sending. */
function resolvePreviewBody(
  body: string,
  opts: { eventName?: string; teamName?: string; senderName?: string }
): string {
  const eventName = opts.eventName ?? "—";
  const teamName = opts.teamName ?? "—";
  const senderName = opts.senderName ?? "—";
  return body
    .replace(/\{\{Team\}\}|\{\{team\}\}|\{\{TeamName\}\}/g, teamName)
    .replace(/\{\{YourName\}\}|\{\{your name\}\}/gi, senderName)
    .replace(/\{\{EventName\}\}|\{\{event name\}\}/gi, eventName);
  // Do NOT replace {{Name}}, {{TeamMembers}}, {{TeamLeaders}}, {{TeamsList}} — server fills those per recipient
}

function getTeamsForEvent(
  allEvents: { id: string; name: string; teamIds?: string[] }[],
  allTeams: Team[],
  eventId?: string | null
): Team[] {
  if (!eventId) return allTeams;
  const ev = allEvents.find((e) => e.id === eventId);
  if (!ev || !Array.isArray(ev.teamIds)) return allTeams;
  return allTeams.filter((t) => (ev.teamIds as string[]).includes(t.id));
}

export default function MessagesPage() {
  const [memberFilter, setMemberFilter] = useState("");
  const { profile } = useAuth();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ message: string; sent: number; failed: number; recipientCount: number } | null>(null);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [scheduleDateTime, setScheduleDateTime] = useState("");
  const [scheduleRecurrence, setScheduleRecurrence] = useState<"none" | "daily" | "weekly">("none");
  const [scheduleRecurrenceTime, setScheduleRecurrenceTime] = useState("09:00");
  const [scheduleRecurrenceDayOfWeek, setScheduleRecurrenceDayOfWeek] = useState(1); // Monday
  const [scheduleRecurrenceEndDate, setScheduleRecurrenceEndDate] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [eventId, setEventId] = useState("");
  const [events, setEvents] = useState<{ id: string; name: string; teamIds?: string[] }[]>([]);
  const [eventTeams, setEventTeams] = useState<{ id: string; name: string }[]>([]);
  const [audienceType, setAudienceType] = useState<"individual" | "sub_team" | "entire_team">("entire_team");
  const [audienceId, setAudienceId] = useState("");
  const [audienceIds, setAudienceIds] = useState<string[]>([]);
  const [channels, setChannels] = useState<("email" | "sms" | "whatsapp" | "push")[]>(["email"]);
  const [recipients, setRecipients] = useState<{ id: string; name: string }[]>([]);
  const [recipientsLoading, setRecipientsLoading] = useState(false);
  const [previewBody, setPreviewBody] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [previewDirty, setPreviewDirty] = useState(false);
  const [scheduledMessages, setScheduledMessages] = useState<ScheduledMessage[]>([]);
  const [scheduledMessagesLoading, setScheduledMessagesLoading] = useState(false);
  const [editingScheduledId, setEditingScheduledId] = useState<string | null>(null);
  const [editScheduleDateTime, setEditScheduleDateTime] = useState("");
  const [editRecurrence, setEditRecurrence] = useState<"none" | "daily" | "weekly">("none");
  const [editRecurrenceTime, setEditRecurrenceTime] = useState("09:00");
  const [editRecurrenceDayOfWeek, setEditRecurrenceDayOfWeek] = useState(1);
  const [editRecurrenceEndDate, setEditRecurrenceEndDate] = useState("");
  const [editTemplateId, setEditTemplateId] = useState("");
  const [editEventId, setEditEventId] = useState("");
  const [editAudienceId, setEditAudienceId] = useState("");
  const [showScheduledMessages, setShowScheduledMessages] = useState(false);
  const [expandedScheduleKey, setExpandedScheduleKey] = useState<string | null>(null);
  const hasHydratedLastUsed = useRef(false);
  const { toast } = useToast();

  const MESSAGES_LAST_USED_KEY = "dcms_messages_lastUsed";

  const templatesSorted = useMemo(() => {
    if (typeof window === "undefined") return templates;
    try {
      const raw = localStorage.getItem(MESSAGES_LAST_USED_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      const lastId = parsed?.templateId;
      if (!lastId || !templates.some((t) => t.id === lastId)) return templates;
      const idx = templates.findIndex((t) => t.id === lastId);
      if (idx <= 0) return templates;
      const copy = [...templates];
      const [item] = copy.splice(idx, 1);
      copy.unshift(item);
      return copy;
    } catch {
      return templates;
    }
  }, [templates]);

  const scheduledSummaries = useMemo(() => {
    type Summary = {
      key: string;
      isRecurring: boolean;
      items: ScheduledMessage[];
      representative: ScheduledMessage;
      nextPending?: ScheduledMessage;
      lastRun?: ScheduledMessage;
    };
    if (!scheduledMessages || scheduledMessages.length === 0) return [] as Summary[];

    const byKey = new Map<string, Summary>();
    const sorted = [...scheduledMessages].sort((a, b) => a.scheduledAt - b.scheduledAt);

    for (const msg of sorted) {
      const isRecurring = msg.recurrence === "daily" || msg.recurrence === "weekly";
      const groupKey = isRecurring
        ? [
            "rec",
            msg.templateId,
            msg.audienceType,
            msg.eventId ?? "",
            msg.audienceId ?? "",
            Array.isArray(msg.audienceIds) ? msg.audienceIds.join(",") : "",
            msg.recurrence ?? "",
            msg.recurrenceTime ?? "",
            msg.recurrenceDayOfWeek ?? "",
            msg.createdBy ?? "",
          ].join("|")
        : `one:${msg.id}`;

      let summary = byKey.get(groupKey);
      if (!summary) {
        summary = {
          key: groupKey,
          isRecurring,
          items: [],
          representative: msg,
        };
        byKey.set(groupKey, summary);
      }
      summary.items.push(msg);
    }

    for (const summary of byKey.values()) {
      const items = [...summary.items].sort((a, b) => a.scheduledAt - b.scheduledAt);
      const nextPending = items.find((m) => m.status === "pending");
      const lastRun = items[items.length - 1];
      summary.nextPending = nextPending;
      summary.lastRun = lastRun;
      summary.representative = nextPending ?? lastRun;
    }

    return Array.from(byKey.values()).sort(
      (a, b) => a.representative.scheduledAt - b.representative.scheduledAt
    );
  }, [scheduledMessages]);

  const fetchScheduledMessages = async () => {
    setScheduledMessagesLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/messages/schedule", { headers });
      if (res.ok) {
        const data = await res.json();
        setScheduledMessages(data.scheduledMessages || []);
      }
    } catch (e) {
      console.error("Failed to fetch scheduled messages:", e);
    } finally {
      setScheduledMessagesLoading(false);
    }
  };

  useEffect(() => {
    if (profile?.role === "member") {
      setLoading(false);
      return;
    }
    const run = async () => {
      const headers = await getAuthHeaders();
      const [tRes, teamsRes, membersRes, eventsRes] = await Promise.all([
        fetch("/api/templates", { headers }),
        fetch("/api/teams", { headers }),
        fetch("/api/members", { headers }),
        fetch("/api/events?limit=100", { headers }),
      ]);
      if (tRes.ok) {
        const d = await tRes.json();
        setTemplates(d.templates ?? []);
      }
      if (teamsRes.ok) {
        const d = await teamsRes.json();
        setTeams(d.teams ?? []);
      }
      if (membersRes.ok) {
        const d = await membersRes.json();
        setMembers(d.members ?? []);
      }
      if (eventsRes?.ok) {
        const d = await eventsRes.json();
        setEvents(d.events ?? []);
      }
      setLoading(false);
    };
    run();
    fetchScheduledMessages();
  }, [profile?.role]);

  useEffect(() => {
    if (hasHydratedLastUsed.current || loading || templates.length === 0) return;
    try {
      const raw = localStorage.getItem(MESSAGES_LAST_USED_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object") return;
      hasHydratedLastUsed.current = true;
      if (parsed.templateId && templates.some((t) => t.id === parsed.templateId)) {
        setTemplateId(parsed.templateId);
      }
      if (parsed.eventId && events.some((e) => e.id === parsed.eventId)) {
        setEventId(parsed.eventId);
      }
      if (parsed.audienceId && teams.some((t) => t.id === parsed.audienceId)) {
        setAudienceId(parsed.audienceId);
      }
    } catch {
      hasHydratedLastUsed.current = true;
    }
  }, [loading, templates, events, teams]);

  const saveLastUsed = (updates: { templateId?: string; eventId?: string; audienceId?: string }) => {
    try {
      const raw = localStorage.getItem(MESSAGES_LAST_USED_KEY);
      const prev = raw ? JSON.parse(raw) : {};
      localStorage.setItem(MESSAGES_LAST_USED_KEY, JSON.stringify({ ...prev, ...updates }));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!eventId) {
      setEventTeams([]);
      setAudienceId("");
      return;
    }
    getAuthHeaders()
      .then((headers) => fetch(`/api/events/${eventId}`, { headers }))
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        const teamsList = d?.event?.teams ?? [];
        setEventTeams(teamsList.map((t: { id: string; name: string }) => ({ id: t.id, name: t.name })));
        setAudienceId("");
      })
      .catch(() => setEventTeams([]));
  }, [eventId]);

  const canFetchRecipients =
    audienceType === "entire_team" ||
    (audienceType === "sub_team" && !!audienceId) ||
    (audienceType === "individual" && (audienceIds.length > 0 || !!audienceId));

  useEffect(() => {
    if (!canFetchRecipients) {
      setRecipients([]);
      return;
    }
    setRecipientsLoading(true);
    const params = new URLSearchParams({
      audienceType,
      ...(eventId ? { eventId } : {}),
      ...(audienceType === "sub_team" && audienceId ? { audienceId } : {}),
      ...(audienceType === "individual" && audienceIds.length > 0 ? { audienceIds: audienceIds.join(",") } : {}),
      ...(audienceType === "individual" && audienceIds.length === 0 && audienceId ? { audienceId } : {}),
    });
    getAuthHeaders()
      .then((headers) => fetch(`/api/messages/recipients?${params}`, { headers }))
      .then((res) => (res.ok ? res.json() : { recipients: [] }))
      .then((d) => setRecipients(Array.isArray(d.recipients) ? d.recipients : []))
      .catch(() => setRecipients([]))
      .finally(() => setRecipientsLoading(false));
  }, [canFetchRecipients, audienceType, audienceId, audienceIds, eventId]);

  // Sync editable preview when template, event, or team selection changes (placeholder values update)
  const selectedTemplate = templates.find((t) => t.id === templateId);
  const selectedEvent = events.find((e) => e.id === eventId);
  const teamsForPicker = audienceType === "sub_team" && eventId && eventTeams.length > 0 ? eventTeams : teams;
  const selectedTeam = audienceId ? teamsForPicker.find((t) => t.id === audienceId) : null;
  useEffect(() => {
    if (!selectedTemplate?.body) {
      setPreviewBody("");
      return;
    }
    const eventName = selectedEvent?.name ?? "";
    const teamName = selectedTeam?.name ?? (audienceType === "entire_team" ? "All teams" : "");
    const senderName =
      (profile?.name != null && String(profile.name).trim()) || profile?.email || "";
    setPreviewBody(resolvePreviewBody(selectedTemplate.body, { eventName, teamName, senderName }));
    setPreviewDirty(false);
  }, [selectedTemplate?.id, selectedTemplate?.body, selectedEvent?.name, audienceType, selectedTeam?.name, profile?.name, profile?.email]);

  const toggleChannel = (ch: "email" | "sms" | "whatsapp" | "push") => {
    if (ch === "whatsapp") return; // WhatsApp disabled for now
    setChannels((prev) => (prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]));
    setSuccess(null);
    setError(null);
  };

  const send = async () => {
    if (!templateId || channels.length === 0) return;
    if (audienceType === "individual" && audienceIds.length === 0 && !audienceId) return;
    setError(null);
    setSuccess(null);
    setSending(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify({
          templateId,
          eventId: eventId || undefined,
          audienceType,
          audienceId: audienceType !== "entire_team" ? audienceId || undefined : undefined,
          audienceIds: audienceType === "individual" && audienceIds.length > 0 ? audienceIds : undefined,
          bodyOverride: previewBody.trim() || undefined,
          subjectOverride: channels.includes("email") && emailSubject.trim() ? emailSubject.trim() : undefined,
          channels: channels.filter((c) => c !== "whatsapp"),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errorParts = [data.error, data.message]
          .filter(Boolean)
          .filter((v, i, arr) => arr.indexOf(v) === i);
        const errorMsg = errorParts.length > 0 ? errorParts.join(" — ") : "Failed to send message";
        setError(errorMsg);
        toast(errorMsg.length > 80 ? `${errorMsg.slice(0, 80)}…` : errorMsg, "error");
        return;
      }
      if (data.ok) {
        const sent = data.sent || 0;
        const failed = data.failed || 0;
        const recipientCount = data.recipientCount || 0;
        
        // If all messages failed, show as error
        if (sent === 0 && failed > 0) {
          const msg = `All messages failed to send. ${data.message || "Check the error details above or server logs for more information."}`;
          setError(msg);
          toast(msg, "error");
          return;
        }
        
        // If some succeeded and some failed, show success with warning
        if (sent > 0 && failed > 0) {
          const msg = `${data.message || "Message sent"} (${failed} failed)`;
          setSuccess({
            message: msg,
            sent,
            failed,
            recipientCount,
          });
          toast(`Message sent to ${sent} recipients (${failed} failed)`, "success");
          return;
        }
        
        // All succeeded
        setSuccess({
          message: data.message || "",
          sent,
          failed,
          recipientCount,
        });
        toast(`Message sent to ${recipientCount} recipients`);
      } else {
        const msg = data.message || "Failed to send message";
        setError(msg);
        toast(msg, "error");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to send message";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSending(false);
    }
  };

  const scheduleSend = async () => {
    if (!templateId || channels.length === 0 || !scheduleDateTime) return;
    setError(null);
    setSuccess(null);
    setScheduling(true);
    try {
      const scheduledTimestamp = new Date(scheduleDateTime).getTime();
      const now = Date.now();
      
      if (scheduledTimestamp <= now) {
        setError("Scheduled time must be in the future");
        toast("Scheduled time must be in the future", "error");
        setScheduling(false);
        return;
      }

      const headers = await getAuthHeaders();
      const body: Record<string, unknown> = {
        templateId,
        eventId: eventId || undefined,
        audienceType,
        audienceId: audienceType !== "entire_team" ? audienceId || undefined : undefined,
        audienceIds: audienceType === "individual" && audienceIds.length > 0 ? audienceIds : undefined,
        subjectOverride: channels.includes("email") && emailSubject.trim() ? emailSubject.trim() : undefined,
        channels: channels.filter((c) => c !== "whatsapp"),
        scheduledAt: scheduledTimestamp,
      };
      if (previewDirty && previewBody.trim()) {
        body.bodyOverride = previewBody.trim();
      }
      if (scheduleRecurrence === "daily") {
        body.recurrence = "daily";
        body.recurrenceTime = scheduleRecurrenceTime;
        if (scheduleRecurrenceEndDate.trim()) body.recurrenceEndDate = scheduleRecurrenceEndDate.trim().slice(0, 10);
      } else if (scheduleRecurrence === "weekly") {
        body.recurrence = "weekly";
        body.recurrenceTime = scheduleRecurrenceTime;
        body.recurrenceDayOfWeek = scheduleRecurrenceDayOfWeek;
        if (scheduleRecurrenceEndDate.trim()) body.recurrenceEndDate = scheduleRecurrenceEndDate.trim().slice(0, 10);
      }
      const res = await fetch("/api/messages/schedule", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errorMsg = data.error || data.message || "Failed to schedule message";
        setError(errorMsg);
        toast(errorMsg, "error");
        return;
      }
      if (data.ok) {
        const scheduledDate = new Date(scheduledTimestamp).toLocaleString();
        setSuccess({
          message: `Message scheduled for ${scheduledDate}`,
          sent: 0,
          failed: 0,
          recipientCount: recipients.length,
        });
        toast(`Message scheduled for ${scheduledDate}`);
        setShowScheduleForm(false);
        setScheduleDateTime("");
        setScheduleRecurrence("none");
        setScheduleRecurrenceTime("09:00");
        setScheduleRecurrenceDayOfWeek(1);
        setScheduleRecurrenceEndDate("");
        await fetchScheduledMessages(); // Refresh scheduled messages list
      } else {
        const msg = data.message || "Failed to schedule message";
        setError(msg);
        toast(msg, "error");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to schedule message";
      setError(msg);
      toast(msg, "error");
    } finally {
      setScheduling(false);
    }
  };

  if (profile?.role === "member") {
    return (
      <div>
        <h1 className="mb-4 text-2xl font-semibold text-stone-900 dark:text-white">Send Message</h1>
        <p className="text-stone-500">You do not have access to this page.</p>
      </div>
    );
  }

  const noRecipientsChosen =
    (audienceType === "individual" && audienceIds.length === 0 && !audienceId) ||
    (audienceType === "sub_team" && !audienceId);
  const sendBlocked =
    sending || scheduling || !templateId || channels.filter((c) => c !== "whatsapp").length === 0 || noRecipientsChosen;
  const peopleCount = canFetchRecipients ? recipients.length : 0;
  const filteredPickMembers = memberFilter.trim()
    ? members.filter((m) => (m.name || "").toLowerCase().includes(memberFilter.trim().toLowerCase()))
    : members;
  const stepClass = "rounded-xl border border-line bg-surface p-4 md:p-6";
  const StepTitle = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <h2 className="mb-4 flex items-center gap-3 text-[17px] font-semibold text-foreground">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-[13px] tabular-nums text-muted">{n}</span>
      {children}
    </h2>
  );
  const audienceOptions: { value: typeof audienceType; label: string }[] = [
    { value: "entire_team", label: "Everyone" },
    { value: "sub_team", label: "One team" },
    { value: "individual", label: "Pick people" },
  ];
  const channelLabel: Record<string, string> = { email: "Email", sms: "Text message", push: "App notification" };

  return (
    <div>
      <PageHeader title="Send message" />
      {loading ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="mx-auto max-w-2xl space-y-4">
          <section className={stepClass}>
            <StepTitle n={1}>Who gets it</StepTitle>
            <div className="space-y-4">
              <Field label="Event" hint={eventId ? "Team lists use this event's teams." : "Uses the regular teams."}>
                <Select
                  value={eventId}
                  onChange={(e) => {
                    const v = e.target.value;
                    setEventId(v);
                    saveLastUsed({ eventId: v });
                  }}
                >
                  <option value="">No event</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <div role="radiogroup" aria-label="Who gets it" className="grid grid-cols-3 overflow-hidden rounded-lg border border-line">
                {audienceOptions.map((o, i) => (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={audienceType === o.value}
                    onClick={() => {
                      setAudienceType(o.value);
                      if (o.value === "individual") setAudienceId("");
                      setAudienceIds([]);
                    }}
                    className={`min-h-[44px] px-2 text-[15px] ${i > 0 ? "border-l border-line" : ""} ${
                      audienceType === o.value ? "bg-stone-100 font-medium text-foreground dark:bg-stone-800" : "text-muted hover:text-foreground"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>

              {audienceType === "sub_team" && (
                <Field label="Team">
                  <Select
                    value={audienceId}
                    onChange={(e) => {
                      const v = e.target.value;
                      setAudienceId(v);
                      saveLastUsed({ audienceId: v });
                    }}
                  >
                    <option value="">Choose a team</option>
                    {teamsForPicker.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}

              {audienceType === "individual" && (
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <TextInput
                      type="search"
                      value={memberFilter}
                      onChange={(e) => setMemberFilter(e.target.value)}
                      placeholder="Find someone"
                      aria-label="Find someone"
                    />
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setAudienceIds(audienceIds.length === members.length ? [] : members.map((m) => m.id));
                        setAudienceId("");
                      }}
                      className="shrink-0 px-3"
                    >
                      {audienceIds.length === members.length ? "Clear" : "Everyone"}
                    </Button>
                  </div>
                  <div className="max-h-64 overflow-y-auto rounded-lg border border-line">
                    {filteredPickMembers.map((m) => (
                      <label key={m.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-line px-3 text-[15px] text-foreground last:border-b-0">
                        <input
                          type="checkbox"
                          checked={audienceIds.includes(m.id)}
                          onChange={() => {
                            setAudienceIds((prev) => (prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]));
                            setAudienceId("");
                          }}
                          className="h-4 w-4 rounded border-line"
                        />
                        <span className="truncate">{m.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {canFetchRecipients && (
                <div className="rounded-lg bg-stone-100 px-4 py-3 dark:bg-stone-800">
                  {recipientsLoading ? (
                    <p className="text-[15px] text-muted">Counting people…</p>
                  ) : recipients.length === 0 ? (
                    <p className="text-[15px] text-muted">No one matches this choice yet.</p>
                  ) : (
                    <details>
                      <summary className="cursor-pointer text-[15px] text-foreground">
                        <span className="font-semibold tabular-nums">{recipients.length}</span> {recipients.length === 1 ? "person" : "people"} will get this.{" "}
                        <span className="text-muted underline underline-offset-4">Show names</span>
                      </summary>
                      <p className="mt-2 text-[13px] leading-relaxed text-muted">{recipients.map((r) => r.name).join(", ")}</p>
                    </details>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className={stepClass}>
            <StepTitle n={2}>What it says</StepTitle>
            <div className="space-y-4">
              <Field label="Template">
                <Select
                  value={templateId}
                  onChange={(e) => {
                    const v = e.target.value;
                    setTemplateId(v);
                    setSuccess(null);
                    setError(null);
                    saveLastUsed({ templateId: v });
                  }}
                >
                  <option value="">Choose a template</option>
                  {templatesSorted.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {selectedTemplate ? (
                <Field
                  label="Message"
                  hint="{{Name}} and {{TeamsList}} become each person's name and teams. Changes here only apply to this send."
                >
                  <textarea
                    value={previewBody}
                    onChange={(e) => {
                      setPreviewBody(e.target.value);
                      setPreviewDirty(true);
                    }}
                    rows={10}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[15px] leading-relaxed text-foreground"
                  />
                </Field>
              ) : (
                <p className="rounded-lg border border-dashed border-line py-6 text-center text-[15px] text-muted">
                  Choose a template to see the message.
                </p>
              )}
            </div>
          </section>

          <section className={stepClass}>
            <StepTitle n={3}>How to send</StepTitle>
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Send by">
                {(["email", "sms", "push"] as const).map((ch) => {
                  const on = channels.includes(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleChannel(ch)}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[15px] ${
                        on ? "border-foreground bg-stone-100 font-medium text-foreground dark:bg-stone-800" : "border-line text-muted hover:text-foreground"
                      }`}
                    >
                      {on && (
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                      )}
                      {channelLabel[ch]}
                    </button>
                  );
                })}
              </div>
              {channels.includes("email") && (
                <Field label="Email subject" hint="Leave blank to use the template name.">
                  <TextInput type="text" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} />
                </Field>
              )}

              {!showScheduleForm ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button variant="primary" onClick={send} disabled={sendBlocked} className="sm:flex-1">
                    {sending ? "Sending…" : peopleCount > 0 ? `Send to ${peopleCount} ${peopleCount === 1 ? "person" : "people"}` : "Send"}
                  </Button>
                  <Button
                    onClick={() => {
                      setShowScheduleForm(true);
                      setScheduleDateTime(toLocalDatetimeLocalString(new Date(Date.now() + 60 * 60 * 1000)));
                    }}
                    disabled={sendBlocked}
                  >
                    Send later
                  </Button>
                </div>
              ) : (
                <div className="space-y-4 rounded-lg border border-line p-4">
                  <Field label="First send">
                    <TextInput
                      type="datetime-local"
                      value={scheduleDateTime}
                      onChange={(e) => setScheduleDateTime(e.target.value)}
                      min={toLocalDatetimeLocalString(new Date())}
                    />
                  </Field>
                  <div role="radiogroup" aria-label="Repeat" className="grid grid-cols-3 overflow-hidden rounded-lg border border-line">
                    {(["none", "daily", "weekly"] as const).map((opt, i) => (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={scheduleRecurrence === opt}
                        onClick={() => setScheduleRecurrence(opt)}
                        className={`min-h-[44px] px-2 text-[15px] ${i > 0 ? "border-l border-line" : ""} ${
                          scheduleRecurrence === opt ? "bg-stone-100 font-medium text-foreground dark:bg-stone-800" : "text-muted hover:text-foreground"
                        }`}
                      >
                        {opt === "none" ? "Once" : opt === "daily" ? "Every day" : "Every week"}
                      </button>
                    ))}
                  </div>
                  {scheduleRecurrence !== "none" && (
                    <div className="grid grid-cols-2 gap-3">
                      {scheduleRecurrence === "weekly" && (
                        <Field label="Day">
                          <Select value={scheduleRecurrenceDayOfWeek} onChange={(e) => setScheduleRecurrenceDayOfWeek(Number(e.target.value))}>
                            {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day, i) => (
                              <option key={day} value={i}>
                                {day}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      )}
                      <Field label="Time">
                        <TextInput type="time" value={scheduleRecurrenceTime} onChange={(e) => setScheduleRecurrenceTime(e.target.value)} />
                      </Field>
                      <Field label="Stop after" hint="Optional" className="col-span-2 sm:col-span-1">
                        <TextInput type="date" value={scheduleRecurrenceEndDate} onChange={(e) => setScheduleRecurrenceEndDate(e.target.value)} />
                      </Field>
                    </div>
                  )}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button variant="primary" onClick={scheduleSend} disabled={scheduling || !scheduleDateTime} className="sm:flex-1">
                      {scheduling ? "Scheduling…" : "Schedule message"}
                    </Button>
                    <Button
                      onClick={() => {
                        setShowScheduleForm(false);
                        setScheduleDateTime("");
                        setScheduleRecurrence("none");
                        setScheduleRecurrenceTime("09:00");
                        setScheduleRecurrenceDayOfWeek(1);
                        setScheduleRecurrenceEndDate("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {success && (
                <div className={`rounded-lg p-4 text-[15px] ${success.failed > 0 ? "bg-absent-bg text-absent" : "bg-present-bg text-present"}`}>
                  <p className="font-semibold">
                    {success.failed > 0
                      ? `Sent to ${success.sent} of ${success.recipientCount}. ${success.failed} didn't go through.`
                      : `Sent to ${success.sent} ${success.sent === 1 ? "person" : "people"}`}
                  </p>
                  {success.message && <p className="mt-1 whitespace-pre-wrap break-words text-[13px]">{success.message}</p>}
                </div>
              )}
              {error && (
                <div className="rounded-lg bg-absent-bg p-4 text-[15px] text-absent">
                  <p className="font-semibold">Message not sent</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[13px]">{error}</p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Scheduled Messages Section */}
      {!loading && (
        <div className="mt-8 rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-700 dark:bg-stone-800">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setShowScheduledMessages(!showScheduledMessages);
                if (!showScheduledMessages && scheduledMessages.length === 0) {
                  fetchScheduledMessages();
                }
              }}
              className="flex items-center gap-2 text-left"
            >
              <h2 className="text-xl font-semibold text-stone-900 dark:text-white">Scheduled messages</h2>
              {scheduledSummaries.length > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                {scheduledSummaries.length}
                </span>
              )}
              <svg
                className={`h-5 w-5 text-stone-500 transition-transform dark:text-stone-400 ${
                  showScheduledMessages ? "rotate-180" : ""
                }`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {showScheduledMessages && (
              <button
                type="button"
                onClick={fetchScheduledMessages}
                disabled={scheduledMessagesLoading}
                className="rounded border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-700"
              >
                {scheduledMessagesLoading ? "Refreshing..." : "Refresh"}
              </button>
            )}
          </div>
          
          {showScheduledMessages && (
            <div className="mt-4">
              {scheduledMessagesLoading ? (
                <p className="text-stone-500">Loading scheduled messages...</p>
              ) : scheduledSummaries.length === 0 ? (
                <p className="text-stone-500">No scheduled messages</p>
              ) : (
                <div className="space-y-3">
                  {scheduledSummaries.map((group) => {
                const msg = group.representative;
                const items = [...group.items].sort((a, b) => a.scheduledAt - b.scheduledAt);
                const runCount = items.length;
                const nextPending = group.nextPending;
                const lastRun = group.lastRun;
                const template = templates.find((t) => t.id === msg.templateId);
                const scheduledDate = new Date(msg.scheduledAt);
                const isPast = scheduledDate.getTime() <= Date.now();
                const statusColors = {
                  pending: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
                  sending: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
                  sent: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
                  failed: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
                };
                const isExpanded = expandedScheduleKey === group.key;
                
                return (
                  <div
                    key={group.key}
                    className="rounded-lg border border-stone-200 bg-stone-50 p-4 dark:border-stone-600 dark:bg-stone-900/30"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedScheduleKey((prev) => (prev === group.key ? null : group.key))
                          }
                          className="mb-2 flex w-full items-center gap-2 text-left"
                        >
                          <span className="font-medium text-stone-900 dark:text-white">
                            {template?.name || "Unknown Template"}
                          </span>
                          <span className={`rounded px-2 py-0.5 text-xs font-medium ${statusColors[msg.status] || statusColors.pending}`}>
                            {msg.status.charAt(0).toUpperCase() + msg.status.slice(1)}
                          </span>
                          {isPast && msg.status === "pending" && (
                            <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                              Overdue
                            </span>
                          )}
                          <svg
                            className={`ml-auto h-4 w-4 text-stone-500 transition-transform dark:text-stone-400 ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                        </button>
                        <div className="space-y-1 text-sm text-stone-600 dark:text-stone-400">
                          <p>
                            <span className="font-medium">Scheduled:</span> {scheduledDate.toLocaleString()}
                          </p>
                          <p>
                            <span className="font-medium">Channels:</span> {msg.channels.map((c) => c.charAt(0).toUpperCase() + c.slice(1)).join(", ")}
                          </p>
                          <p>
                            <span className="font-medium">Audience:</span>{" "}
                            {msg.audienceType === "entire_team"
                              ? "Entire Team"
                              : msg.audienceType === "sub_team"
                              ? "One team"
                              : "Individual"}
                          </p>
                          {(msg.recurrence === "daily" || msg.recurrence === "weekly") && (
                            <>
                              <p>
                                <span className="font-medium">Recurring:</span>{" "}
                                {msg.recurrence === "daily"
                                  ? `Every day at ${msg.recurrenceTime ?? "—"}`
                                  : `Every ${
                                      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][msg.recurrenceDayOfWeek ?? 0]
                                    } at ${msg.recurrenceTime ?? "—"}`}
                                {msg.recurrenceEndDate ? ` until ${msg.recurrenceEndDate}` : ""}
                              </p>
                              <p>
                                <span className="font-medium">Runs:</span> {runCount}
                                {nextPending && ` · Next: ${new Date(nextPending.scheduledAt).toLocaleString()}`}
                                {lastRun && lastRun.sentAt && ` · Last sent: ${new Date(lastRun.sentAt).toLocaleString()}`}
                              </p>
                            </>
                          )}
                          {msg.error && (
                            <p className="text-red-600 dark:text-red-400">
                              <span className="font-medium">Error:</span> {msg.error}
                            </p>
                          )}
                          {msg.sentAt && (
                            <p>
                              <span className="font-medium">Sent at:</span> {new Date(msg.sentAt).toLocaleString()}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="ml-4 flex gap-2">
                        {(() => {
                          const isRecurring = msg.recurrence === "daily" || msg.recurrence === "weekly";
                          const endDate = typeof msg.recurrenceEndDate === "string" ? msg.recurrenceEndDate.slice(0, 10) : null;
                          const todayStr = today();
                          const pastEndDate = endDate != null && endDate !== "" && todayStr > endDate;
                          const showEdit =
                            msg.status === "pending" ||
                            (isRecurring && (msg.status === "sent" || msg.status === "failed") && !pastEndDate);
                          return showEdit ? (
                            <button
                              type="button"
                            onClick={() => {
                              setEditingScheduledId(msg.id);
                              const nextDate = msg.status === "pending" ? msg.scheduledAt : Date.now() + 60 * 60 * 1000;
                              setEditScheduleDateTime(toLocalDatetimeLocalString(new Date(nextDate)));
                                setEditTemplateId(msg.templateId);
                                setEditEventId(typeof msg.eventId === "string" ? msg.eventId : "");
                                setEditAudienceId(typeof msg.audienceId === "string" ? msg.audienceId : "");
                              setEditRecurrence((msg.recurrence === "daily" || msg.recurrence === "weekly") ? msg.recurrence : "none");
                              setEditRecurrenceTime(msg.recurrenceTime ?? "09:00");
                              setEditRecurrenceDayOfWeek(typeof msg.recurrenceDayOfWeek === "number" ? msg.recurrenceDayOfWeek : 1);
                              setEditRecurrenceEndDate(typeof msg.recurrenceEndDate === "string" ? msg.recurrenceEndDate.slice(0, 10) : "");
                            }}
                              className="rounded border border-stone-300 px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-700"
                            >
                              Edit
                            </button>
                          ) : null;
                        })()}
                        <button
                          type="button"
                          onClick={async () => {
                            const idsToDelete = group.isRecurring ? items.map((run) => run.id) : [msg.id];
                            const confirmText = group.isRecurring
                              ? `Delete this recurring series permanently?\n\nThis will remove all ${idsToDelete.length} run(s) from the database.`
                              : "Delete this scheduled message permanently from the database?";
                            if (!confirm(confirmText)) return;
                            try {
                              const headers = await getAuthHeaders();
                              const results = await Promise.all(
                                idsToDelete.map(async (id) => {
                                  const res = await fetch(`/api/messages/schedule/${id}`, {
                                    method: "DELETE",
                                    headers,
                                  });
                                  if (res.ok) return { ok: true as const };
                                  const data = await res.json().catch(() => ({}));
                                  return { ok: false as const, error: data.error as string | undefined };
                                })
                              );
                              const failed = results.filter((r) => !r.ok);
                              if (failed.length === 0) {
                                await fetchScheduledMessages();
                                setSuccess({
                                  message:
                                    idsToDelete.length > 1
                                      ? `Recurring series deleted (${idsToDelete.length} run(s) removed)`
                                      : "Scheduled message deleted",
                                  sent: 0,
                                  failed: 0,
                                  recipientCount: 0,
                                });
                                toast(
                                  idsToDelete.length > 1
                                    ? `Recurring series deleted (${idsToDelete.length} run(s))`
                                    : "Scheduled message deleted"
                                );
                              } else {
                                const firstErr = failed[0];
                                const err =
                                  firstErr && "error" in firstErr && firstErr.error
                                    ? firstErr.error
                                    : `Failed to delete ${failed.length} of ${idsToDelete.length} item(s)`;
                                setError(err);
                                toast(err, "error");
                              }
                            } catch {
                              setError("Failed to delete scheduled message");
                              toast("Failed to delete scheduled message", "error");
                            }
                          }}
                          className="rounded border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 dark:border-red-600 dark:text-red-400 dark:hover:bg-red-900/20"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    
                    {/* Runs list for recurring series */}
                    {group.isRecurring && isExpanded && (
                      <div className="mt-3 rounded border border-stone-200 bg-white p-3 text-xs dark:border-stone-600 dark:bg-stone-800">
                        <p className="mb-2 font-medium text-stone-700 dark:text-stone-200">Runs</p>
                        <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                          {items.map((run) => {
                            const details = run.sendDetails as { recipientId: string; recipientName: string; channels: { channel: string; ok: boolean; error?: string | null }[] }[] | undefined;
                            return (
                              <div
                                key={run.id}
                                className="rounded border border-stone-200 bg-stone-50/50 py-2 px-2 dark:border-stone-600 dark:bg-stone-900/30"
                              >
                                <div className="mb-1.5 flex items-center justify-between">
                                  <p className="font-medium text-stone-700 dark:text-stone-200">
                                    {new Date(run.scheduledAt).toLocaleString()}
                                  </p>
                                  <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                                    run.status === "sent" ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300" :
                                    run.status === "failed" ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300" :
                                    run.status === "sending" ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300" :
                                    "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300"
                                  }`}>
                                    {run.status.charAt(0).toUpperCase() + run.status.slice(1)}
                                  </span>
                                </div>
                                {run.sentAt && (
                                  <p className="mb-1.5 text-stone-500 dark:text-stone-400">
                                    Sent at {new Date(run.sentAt).toLocaleString()}
                                  </p>
                                )}
                                {run.error && (
                                  <p className="mb-1.5 text-red-600 dark:text-red-400">
                                    {run.error}
                                  </p>
                                )}
                                {details && details.length > 0 && (
                                  <div className="mt-2 border-t border-stone-200 pt-2 dark:border-stone-600">
                                    <p className="mb-1 font-medium text-stone-600 dark:text-stone-300">Per recipient & channel</p>
                                    <ul className="space-y-2">
                                      {details.map((rec) => (
                                        <li key={rec.recipientId} className="rounded border border-stone-200 bg-white py-1.5 px-2 dark:border-stone-600 dark:bg-stone-800">
                                          <p className="font-medium text-stone-800 dark:text-stone-200">{rec.recipientName}</p>
                                          <ul className="mt-1 space-y-0.5 pl-2">
                                            {rec.channels.map((ch) => (
                                              <li key={ch.channel} className="flex items-start gap-2 text-stone-600 dark:text-stone-400">
                                                <span className="capitalize">{ch.channel}:</span>
                                                {ch.ok ? (
                                                  <span className="text-green-600 dark:text-green-400">✓ Sent</span>
                                                ) : (
                                                  <span className="text-red-600 dark:text-red-400">
                                                    ✗ Failed{ch.error ? ` — ${ch.error}` : ""}
                                                  </span>
                                                )}
                                              </li>
                                            ))}
                                          </ul>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    
                    {/* Edit form */}
                    {editingScheduledId === msg.id && (
                      <div className="mt-4 rounded border border-stone-200 bg-white p-3 dark:border-stone-600 dark:bg-stone-800">
                        <label className="mb-2 block text-sm font-medium text-stone-700 dark:text-stone-300">
                          New Scheduled Date & Time
                        </label>
                        <input
                          type="datetime-local"
                          value={editScheduleDateTime}
                          onChange={(e) => setEditScheduleDateTime(e.target.value)}
                          min={toLocalDatetimeLocalString(new Date())}
                          className="mb-3 w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                        />
                        <div className="mb-3 grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                              Template
                            </label>
                            <select
                              value={editTemplateId || msg.templateId}
                              onChange={(e) => setEditTemplateId(e.target.value)}
                              className="w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                            >
                              {templatesSorted.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                              Event (optional)
                            </label>
                            <select
                              value={editEventId || (typeof msg.eventId === "string" ? msg.eventId : "")}
                              onChange={(e) => setEditEventId(e.target.value)}
                              className="w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                            >
                              <option value="">No event</option>
                              {events.map((ev) => (
                                <option key={ev.id} value={ev.id}>
                                  {ev.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        {msg.audienceType === "sub_team" && (
                          <div className="mb-3">
                            <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                              Team
                            </label>
                            <select
                              value={editAudienceId || (typeof msg.audienceId === "string" ? msg.audienceId : "")}
                              onChange={(e) => setEditAudienceId(e.target.value)}
                              className="w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                            >
                              <option value="">Select team</option>
                              {getTeamsForEvent(events, teams, editEventId || (typeof msg.eventId === "string" ? msg.eventId : "")).map(
                                (t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                )
                              )}
                            </select>
                          </div>
                        )}
                        <div className="mb-3">
                          <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">Recurring</label>
                          <div className="flex flex-wrap gap-3">
                            {(["none", "daily", "weekly"] as const).map((opt) => (
                              <label key={opt} className="flex cursor-pointer items-center gap-2 text-sm">
                                <input
                                  type="radio"
                                  name={`editRecurrence-${msg.id}`}
                                  checked={editRecurrence === opt}
                                  onChange={() => setEditRecurrence(opt)}
                                  className="rounded border-stone-300"
                                />
                                <span>{opt === "none" ? "One-time" : opt === "daily" ? "Every day" : "Every week"}</span>
                              </label>
                            ))}
                          </div>
                          {editRecurrence === "daily" && (
                            <div className="mt-2 flex items-center gap-2">
                              <span className="text-sm text-stone-500">at</span>
                              <input
                                type="time"
                                value={editRecurrenceTime}
                                onChange={(e) => setEditRecurrenceTime(e.target.value)}
                                className="rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                              />
                            </div>
                          )}
                          {editRecurrence === "weekly" && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className="text-sm text-stone-500">Every</span>
                              <select
                                value={editRecurrenceDayOfWeek}
                                onChange={(e) => setEditRecurrenceDayOfWeek(Number(e.target.value))}
                                className="rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                              >
                                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, i) => (
                                  <option key={day} value={i}>{day}</option>
                                ))}
                              </select>
                              <span className="text-sm text-stone-500">at</span>
                              <input
                                type="time"
                                value={editRecurrenceTime}
                                onChange={(e) => setEditRecurrenceTime(e.target.value)}
                                className="rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:text-white"
                              />
                            </div>
                          )}
                          {(editRecurrence === "daily" || editRecurrence === "weekly") && (
                            <div className="mt-2">
                              <label className="mr-2 text-sm text-stone-500">End date (optional)</label>
                              <input
                                type="date"
                                value={editRecurrenceEndDate}
                                onChange={(e) => setEditRecurrenceEndDate(e.target.value)}
                                className="rounded border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                              />
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!editScheduleDateTime) return;
                              const newTimestamp = new Date(editScheduleDateTime).getTime();
                              if (newTimestamp <= Date.now()) {
                                setError("Scheduled time must be in the future");
                                toast("Scheduled time must be in the future", "error");
                                return;
                              }
                              try {
                                const headers = await getAuthHeaders();
                                const body: Record<string, unknown> = { scheduledAt: newTimestamp };
                                if (editRecurrence === "none") {
                                  body.recurrence = null;
                                  body.recurrenceEndDate = null;
                                } else if (editRecurrence === "daily") {
                                  body.recurrence = "daily";
                                  body.recurrenceTime = editRecurrenceTime;
                                  body.recurrenceEndDate = editRecurrenceEndDate.trim() || null;
                                } else {
                                  body.recurrence = "weekly";
                                  body.recurrenceTime = editRecurrenceTime;
                                  body.recurrenceDayOfWeek = editRecurrenceDayOfWeek;
                                  body.recurrenceEndDate = editRecurrenceEndDate.trim() || null;
                                }
                                body.templateId = editTemplateId || msg.templateId;
                                const effectiveEventId = editEventId || (typeof msg.eventId === "string" ? msg.eventId : "");
                                body.eventId = effectiveEventId || null;
                                if (msg.audienceType === "sub_team") {
                                  const effectiveAudienceId =
                                    editAudienceId || (typeof msg.audienceId === "string" ? msg.audienceId : "");
                                  body.audienceId = effectiveAudienceId || null;
                                }
                                const res = await fetch(`/api/messages/schedule/${msg.id}`, {
                                  method: "PATCH",
                                  headers,
                                  body: JSON.stringify(body),
                                });
                                if (res.ok) {
                                  setEditingScheduledId(null);
                                  setEditScheduleDateTime("");
                                  setEditRecurrence("none");
                                  setEditRecurrenceTime("09:00");
                                  setEditRecurrenceDayOfWeek(1);
                                  setEditRecurrenceEndDate("");
                                  await fetchScheduledMessages();
                                  setSuccess({
                                    message: "Scheduled message updated",
                                    sent: 0,
                                    failed: 0,
                                    recipientCount: 0,
                                  });
                                  toast("Scheduled message updated");
                                } else {
                                  const data = await res.json().catch(() => ({}));
                                  const err = data.error || "Failed to update scheduled message";
                                  setError(err);
                                  toast(err, "error");
                                }
                              } catch {
                                setError("Failed to update scheduled message");
                                toast("Failed to update scheduled message", "error");
                              }
                            }}
                            className="rounded bg-amber-600 px-3 py-1.5 text-sm text-white hover:bg-amber-700"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingScheduledId(null);
                              setEditScheduleDateTime("");
                              setEditRecurrence("none");
                              setEditRecurrenceTime("09:00");
                              setEditRecurrenceDayOfWeek(1);
                              setEditRecurrenceEndDate("");
                              setEditTemplateId("");
                              setEditEventId("");
                              setEditAudienceId("");
                            }}
                            className="rounded border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
