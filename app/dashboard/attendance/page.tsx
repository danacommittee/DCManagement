"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { getAuthHeaders } from "@/lib/api";
import { Card } from "@/components/Card";
import { Button, EmptyState, Field, PageHeader, Select, SkeletonRows, TextInput } from "@/components/ui";
import { addDays, formatDay, getDatesInRange, today } from "@/lib/dates";
import type { Team } from "@/types";
import type { Event } from "@/types";

type Mark = "present" | "absent" | null;

type TeamSheet = {
  members: { id: string; name: string }[];
  marks: Record<string, Mark>;
  saved: { submittedByName?: string } | null;
  startTime: string;
  endTime: string;
  notes: string;
};

function initials(name: string) {
  const parts = name.replace(/^(Bhai|Mulla|Shaikh|Sheikh|Dr\.?)\s+/i, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[parts.length - 1]?.[0] ?? "")).toUpperCase();
}

export default function AttendancePage() {
  const { profile } = useAuth();
  const searchParams = useSearchParams();
  const urlEventId = searchParams.get("eventId") ?? "";
  const urlDate = searchParams.get("date") ?? "";
  const urlTeamId = searchParams.get("teamId") ?? "";

  if (!profile) return null;

  if (profile.role === "member") {
    return (
      <MemberAttendanceLoader
        urlEventId={urlEventId || undefined}
        urlDate={urlDate && urlDate <= today() ? urlDate : undefined}
        myMemberId={profile.id}
      />
    );
  }

  return (
    <LeaderAttendance
      profileId={profile.id}
      profileName={profile.name}
      isSuperAdmin={profile.role === "super_admin"}
      urlEventId={urlEventId}
      urlDate={urlDate}
      urlTeamId={urlTeamId}
    />
  );
}

/** Loads teams/events for the member check-in view. */
function MemberAttendanceLoader({
  urlEventId,
  urlDate,
  myMemberId,
}: {
  urlEventId?: string;
  urlDate?: string;
  myMemberId: string;
}) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [events, setEvents] = useState<Event[]>([]);

  useEffect(() => {
    let cancelled = false;
    getAuthHeaders()
      .then((headers) => Promise.all([fetch("/api/teams", { headers }), fetch("/api/events?limit=100", { headers })]))
      .then(async ([teamsRes, eventsRes]) => {
        if (cancelled) return;
        if (teamsRes.ok) setTeams(((await teamsRes.json()).teams ?? []) as Team[]);
        if (eventsRes.ok) setEvents(((await eventsRes.json()).events ?? []) as Event[]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const startedEvents = events.filter((e) => today() >= e.dateFrom.slice(0, 10));
  return (
    <MemberAttendanceView
      teams={teams}
      events={startedEvents}
      allEvents={events}
      myTeamIds={teams.map((t) => t.id)}
      myMemberId={myMemberId}
      urlEventId={urlEventId}
      urlDate={urlDate}
    />
  );
}

/** Team leads and super admins: mark one team for one day. */
function LeaderAttendance({
  profileId,
  profileName,
  isSuperAdmin,
  urlEventId,
  urlDate,
  urlTeamId,
}: {
  profileId: string;
  profileName: string;
  isSuperAdmin: boolean;
  urlEventId: string;
  urlDate: string;
  urlTeamId: string;
}) {
  const { toast } = useToast();
  const [events, setEvents] = useState<Event[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loaded, setLoaded] = useState(false);
  const todayStr = today();

  const [eventId, setEventId] = useState<string | null>(urlEventId || null);
  const [teamId, setTeamId] = useState<string>(urlTeamId);
  const [date, setDate] = useState<string>(urlDate && urlDate <= todayStr ? urlDate : todayStr);
  const [sheet, setSheet] = useState<TeamSheet | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  // Load teams and events once.
  useEffect(() => {
    let cancelled = false;
    getAuthHeaders()
      .then((headers) => Promise.all([fetch("/api/teams", { headers }), fetch("/api/events?limit=100", { headers })]))
      .then(async ([teamsRes, eventsRes]) => {
        if (cancelled) return;
        const t = teamsRes.ok ? (((await teamsRes.json()).teams ?? []) as Team[]) : [];
        const e = eventsRes.ok ? (((await eventsRes.json()).events ?? []) as Event[]) : [];
        setTeams(t);
        setEvents(e);
        setLoaded(true);
      })
      .catch(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const myTeamIds = useMemo(
    () => teams.filter((t) => t.leaderId === profileId || t.leader2Id === profileId).map((t) => t.id),
    [teams, profileId]
  );
  const runningToday = useMemo(
    () => events.filter((e) => e.dateFrom.slice(0, 10) <= todayStr && todayStr <= e.dateTo.slice(0, 10)),
    [events, todayStr]
  );
  const startedEvents = useMemo(() => events.filter((e) => e.dateFrom.slice(0, 10) <= todayStr), [events, todayStr]);

  // The event in use: chosen, from the link, or the one running today.
  const effectiveEventId = eventId ?? (urlEventId || runningToday[0]?.id || "");
  const event = events.find((e) => e.id === effectiveEventId) ?? null;
  const eventDates = event ? getDatesInRange(event.dateFrom, event.dateTo).filter((d) => d <= todayStr) : [];

  // Teams offered: the event's teams (or all teams); team leads only see their own.
  const teamOptions = useMemo(() => {
    let list = event ? teams.filter((t) => event.teamIds.includes(t.id)) : teams;
    if (!isSuperAdmin) list = list.filter((t) => myTeamIds.includes(t.id));
    // Today's wrap-up team first, then your teams, then the rest.
    const dow = new Date(todayStr + "T00:00:00Z").getUTCDay();
    const rank = (t: Team) =>
      (t.isWrapUp && t.dayOfWeek === dow && !event ? 0 : 2) + (myTeamIds.includes(t.id) ? 0 : 1);
    return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [event, teams, isSuperAdmin, myTeamIds, todayStr]);

  const effectiveTeamId = teamOptions.some((t) => t.id === teamId) ? teamId : teamOptions[0]?.id ?? "";
  const effectiveDate = event && eventDates.length > 0 && !eventDates.includes(date)
    ? (eventDates.includes(todayStr) ? todayStr : eventDates[eventDates.length - 1])
    : date;
  const team = teams.find((t) => t.id === effectiveTeamId) ?? null;

  // Load the sheet for the chosen team/day.
  useEffect(() => {
    if (!effectiveTeamId || effectiveDate > todayStr) return;
    let cancelled = false;
    const params = new URLSearchParams({ teamId: effectiveTeamId, date: effectiveDate, expand: "members" });
    if (event) params.set("eventId", event.id);
    else params.set("adhoc", "1");
    Promise.resolve()
      .then(() => {
        if (!cancelled) setSheetLoading(true);
        return getAuthHeaders();
      })
      .then((headers) => fetch(`/api/attendance?${params}`, { headers }))
      .then((res) => res.json())
      .then((d) => {
        if (cancelled) return;
        const members = (d.members ?? []) as { id: string; name: string }[];
        const rec = d.record ?? null;
        const present: string[] = rec?.presentIds ?? [];
        const absent: string[] = rec?.absentIds ?? [];
        const marks: Record<string, Mark> = {};
        members.forEach((m) => {
          marks[m.id] = present.includes(m.id) ? "present" : absent.includes(m.id) ? "absent" : null;
        });
        setSheet({
          members,
          marks,
          saved: rec ? { submittedByName: rec.submittedByName } : null,
          startTime: rec?.startTime ?? "",
          endTime: rec?.endTime ?? "",
          notes: rec?.notes ?? "",
        });
        setShowDetails(!!(rec?.startTime || rec?.endTime || rec?.notes));
      })
      .catch(() => !cancelled && setSheet(null))
      .finally(() => !cancelled && setSheetLoading(false));
    return () => {
      cancelled = true;
    };
  }, [effectiveTeamId, effectiveDate, event, todayStr]);

  const setMark = (id: string, m: Mark) =>
    setSheet((s) => (s ? { ...s, marks: { ...s.marks, [id]: s.marks[id] === m ? null : m } } : s));

  const everyonePresent = () =>
    setSheet((s) => (s ? { ...s, marks: Object.fromEntries(s.members.map((m) => [m.id, "present" as Mark])) } : s));

  const copyYesterday = async () => {
    if (!sheet) return;
    setCopying(true);
    try {
      const params = new URLSearchParams({ teamId: effectiveTeamId, to: addDays(effectiveDate, -1), expand: "members" });
      if (event) params.set("eventId", event.id);
      else params.set("adhoc", "1");
      const headers = await getAuthHeaders();
      const d = await (await fetch(`/api/attendance?${params}`, { headers })).json();
      const rec = d.record;
      if (!rec) {
        toast("No earlier attendance to copy");
        return;
      }
      const present: string[] = rec.presentIds ?? [];
      setSheet((s) =>
        s
          ? {
              ...s,
              marks: Object.fromEntries(s.members.map((m) => [m.id, (present.includes(m.id) ? "present" : "absent") as Mark])),
            }
          : s
      );
      toast(`Copied from ${formatDay(rec.date ?? addDays(effectiveDate, -1), { relative: true, todayStr })}`);
    } catch {
      toast("Couldn't copy earlier attendance. Try again.");
    } finally {
      setCopying(false);
    }
  };

  const save = async () => {
    if (!sheet || !effectiveTeamId) return;
    setSaving(true);
    try {
      const presentIds = sheet.members.filter((m) => sheet.marks[m.id] === "present").map((m) => m.id);
      const absentIds = sheet.members.filter((m) => sheet.marks[m.id] !== "present").map((m) => m.id);
      const headers = await getAuthHeaders();
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers,
        body: JSON.stringify({
          ...(event ? { eventId: event.id } : {}),
          teamId: effectiveTeamId,
          date: effectiveDate,
          presentIds,
          absentIds,
          startTime: sheet.startTime.trim() || undefined,
          endTime: sheet.endTime.trim() || undefined,
          notes: sheet.notes.trim() || undefined,
        }),
      });
      if (res.ok) {
        setSheet((s) =>
          s
            ? {
                ...s,
                marks: Object.fromEntries(s.members.map((m) => [m.id, (presentIds.includes(m.id) ? "present" : "absent") as Mark])),
                saved: { submittedByName: profileName },
              }
            : s
        );
        toast("Attendance saved");
      } else {
        const err = await res.json().catch(() => ({}));
        toast(err.error || "Attendance wasn't saved. Try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) {
    return (
      <div>
        <PageHeader title="Attendance" />
        <SkeletonRows rows={6} />
      </div>
    );
  }

  const markedCount = sheet ? sheet.members.filter((m) => sheet.marks[m.id]).length : 0;
  const presentCount = sheet ? sheet.members.filter((m) => sheet.marks[m.id] === "present").length : 0;
  const total = sheet?.members.length ?? 0;
  const unmarked = total - markedCount;
  const eventNotStarted = event != null && event.dateFrom.slice(0, 10) > todayStr;

  return (
    <div className="pb-24">
      <PageHeader
        title="Attendance"
        description={`${formatDay(effectiveDate, { relative: true, todayStr })}${event ? `, ${event.name}` : ""}`}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Event">
          <Select
            value={effectiveEventId}
            onChange={(e) => {
              setEventId(e.target.value);
              setTeamId("");
            }}
          >
            <option value="">No event</option>
            {startedEvents.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Day">
          {event && eventDates.length > 0 ? (
            <Select value={effectiveDate} onChange={(e) => setDate(e.target.value)}>
              {[...eventDates].reverse().map((d) => (
                <option key={d} value={d}>
                  {formatDay(d, { relative: true, todayStr })}
                </option>
              ))}
            </Select>
          ) : (
            <TextInput
              type="date"
              value={effectiveDate}
              max={todayStr}
              onChange={(e) => e.target.value && e.target.value <= todayStr && setDate(e.target.value)}
            />
          )}
        </Field>
        <Field label="Team" className="col-span-2 sm:col-span-1">
          <Select value={effectiveTeamId} onChange={(e) => setTeamId(e.target.value)} disabled={teamOptions.length === 0}>
            {teamOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {myTeamIds.includes(t.id) && isSuperAdmin ? " (yours)" : ""}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {eventNotStarted ? (
        <EmptyState
          title={`${event!.name} hasn't started`}
          body={`You can mark attendance from ${formatDay(event!.dateFrom, { todayStr })}.`}
        />
      ) : teamOptions.length === 0 ? (
        <EmptyState
          title={isSuperAdmin ? "This event has no teams" : "You don't lead a team here"}
          body={isSuperAdmin ? "Add teams to the event, then come back to mark attendance." : "Ask a super admin to make you a team lead."}
          action={isSuperAdmin && event ? <Link href={`/dashboard/events/${event.id}`} className="text-[15px] font-medium text-primary">Open event</Link> : undefined}
        />
      ) : sheetLoading || !sheet ? (
        <SkeletonRows rows={6} />
      ) : sheet.members.length === 0 ? (
        <EmptyState
          title={`No one is on ${team?.name ?? "this team"} yet`}
          body="Add people to the team first."
          action={<Link href="/dashboard/teams" className="text-[15px] font-medium text-primary">Open teams</Link>}
        />
      ) : (
        <section className="rounded-xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-semibold text-foreground">{team?.name}</h2>
              <p className="text-[13px] text-muted">
                {sheet.saved
                  ? `Saved${sheet.saved.submittedByName ? ` by ${sheet.saved.submittedByName}` : ""}. Changes need saving again.`
                  : `${total} people, not saved yet`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={everyonePresent}>Everyone present</Button>
              <Button variant="ghost" onClick={copyYesterday} disabled={copying}>
                {copying ? "Copying…" : "Same as last time"}
              </Button>
            </div>
          </div>

          <ul>
            {sheet.members.map((m) => {
              const mark = sheet.marks[m.id];
              return (
                <li key={m.id} className="flex min-h-[60px] items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                      mark === "present"
                        ? "bg-present-bg text-present"
                        : mark === "absent"
                          ? "bg-absent-bg text-absent"
                          : "bg-stone-100 text-muted dark:bg-stone-800"
                    }`}
                  >
                    {initials(m.name)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[15px] text-foreground">{m.name}</span>
                  <div className="flex shrink-0 overflow-hidden rounded-lg border border-line" role="group" aria-label={`Attendance for ${m.name}`}>
                    <button
                      type="button"
                      onClick={() => setMark(m.id, "present")}
                      aria-pressed={mark === "present"}
                      aria-label="Present"
                      title="Present"
                      className={`flex min-h-[44px] w-12 items-center justify-center sm:w-auto sm:min-w-[84px] sm:gap-1.5 sm:px-3 ${
                        mark === "present" ? "bg-present-bg text-present" : "text-muted hover:bg-stone-100 dark:hover:bg-stone-800"
                      }`}
                    >
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                      <span className="hidden text-[13px] font-medium sm:inline">Present</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMark(m.id, "absent")}
                      aria-pressed={mark === "absent"}
                      aria-label="Absent"
                      title="Absent"
                      className={`flex min-h-[44px] w-12 items-center justify-center border-l border-line sm:w-auto sm:min-w-[84px] sm:gap-1.5 sm:px-3 ${
                        mark === "absent" ? "bg-absent-bg text-absent" : "text-muted hover:bg-stone-100 dark:hover:bg-stone-800"
                      }`}
                    >
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" d="M7 7l10 10M17 7L7 17" /></svg>
                      <span className="hidden text-[13px] font-medium sm:inline">Absent</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="border-t border-line p-4">
            {showDetails ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Start time">
                  <TextInput type="time" value={sheet.startTime} onChange={(e) => setSheet({ ...sheet, startTime: e.target.value })} />
                </Field>
                <Field label="End time">
                  <TextInput type="time" value={sheet.endTime} onChange={(e) => setSheet({ ...sheet, endTime: e.target.value })} />
                </Field>
                <Field label="Notes" className="sm:col-span-3">
                  <textarea
                    value={sheet.notes}
                    onChange={(e) => setSheet({ ...sheet, notes: e.target.value })}
                    rows={2}
                    placeholder="Ran short on thaals, two people left early"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[15px] text-foreground placeholder:text-muted"
                  />
                </Field>
              </div>
            ) : (
              <button type="button" onClick={() => setShowDetails(true)} className="text-[15px] font-medium text-primary">
                Add times or notes
              </button>
            )}
          </div>
        </section>
      )}

      {sheet && sheet.members.length > 0 && !sheetLoading && !eventNotStarted && (
        <div className="fixed inset-x-0 bottom-[56px] z-10 border-t border-line bg-surface/95 backdrop-blur md:bottom-0 md:left-60">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 md:px-8">
            <p className="min-w-0 flex-1 text-[13px] text-muted tabular-nums">
              {unmarked === 0
                ? `${presentCount} present, ${total - presentCount} absent`
                : `${markedCount} of ${total} marked. Unmarked people are saved as absent.`}
            </p>
            <Button variant="primary" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save attendance"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function MemberAttendanceView({
  teams,
  events,
  allEvents,
  myTeamIds,
  myMemberId,
  urlEventId,
  urlDate,
}: {
  teams: Team[];
  events: Event[];
  allEvents: Event[];
  myTeamIds: string[];
  myMemberId: string;
  urlEventId?: string;
  urlDate?: string;
}) {
  const [venueRequired, setVenueRequired] = useState<boolean | null>(null);
  const [locationOk, setLocationOk] = useState<boolean | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<Record<string, boolean>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [eventDateById, setEventDateById] = useState<Record<string, string>>({});
  const [pendingEvents, setPendingEvents] = useState<{ eventId: string; eventName: string; dates: string[] }[]>([]);

  const eventTeamKey = (eventId: string, teamId: string, dateStr?: string) =>
    dateStr ? `${eventId}:${teamId}:${dateStr}` : `${eventId}:${teamId}`;


  // For a given event + team, decide if the current member is in that team for this event,
  // honoring per-event teamOverrides if present; otherwise fall back to base team membership.
  const isInTeamForEvent = (ev: Event, teamId: string): boolean => {
    const team = teams.find((t) => t.id === teamId);
    const overrides = (ev.teamOverrides as Record<string, { memberIds?: string[] }> | undefined) ?? undefined;
    const overrideForTeam = overrides?.[teamId];
    if (overrideForTeam && Array.isArray(overrideForTeam.memberIds)) {
      return overrideForTeam.memberIds.includes(myMemberId);
    }
    return team ? team.memberIds.includes(myMemberId) : false;
  };

  const focusedEvent = urlEventId && urlDate
    ? allEvents.find((e) => e.id === urlEventId && urlDate >= e.dateFrom.slice(0, 10) && urlDate <= e.dateTo.slice(0, 10))
    : null;
  const focusedEventTeams = focusedEvent
    ? teams.filter((t) => focusedEvent.teamIds.includes(t.id) && isInTeamForEvent(focusedEvent, t.id))
    : [];

  // Default each event's selected date to today (if in range) otherwise latest allowed date <= today
  useEffect(() => {
    if (!events || events.length === 0) return;
    setEventDateById((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const ev of events) {
        if (next[ev.id]) continue;
        const allowed = getDatesInRange(ev.dateFrom, ev.dateTo).filter((d) => d <= today());
        if (allowed.length === 0) continue;
        const defaultDate = allowed.includes(today()) ? today() : allowed[allowed.length - 1];
        next[ev.id] = defaultDate;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [events]);

  useEffect(() => {
    fetch("/api/attendance/pending")
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.pendingSelfEvents)) {
          setPendingEvents(d.pendingSelfEvents);
        }
      })
      .catch(() => {
        // ignore
      });
  }, []);

  useEffect(() => {
    fetch("/api/attendance/venue")
      .then((res) => res.json())
      .then((d) => setVenueRequired(d.required === true))
      .catch(() => setVenueRequired(false));
  }, []);

  // When venue requires location, try to get position on load (e.g. after refresh) if permission already granted
  useEffect(() => {
    if (venueRequired !== true || !navigator.geolocation) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!cancelled) {
          setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setLocationOk(true);
          setLocationError(null);
        }
      },
      () => {
        if (!cancelled) setLocationOk(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 }
    );
    return () => {
      cancelled = true;
    };
  }, [venueRequired]);

  const requestLocation = () => {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError("Geolocation is not supported by your browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocationOk(true);
      },
      () => {
        setLocationOk(false);
        setLocationError("Your location isn't available. Allow location access for this site, then try again.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const canMark = venueRequired === false || (venueRequired === true && locationOk === true);

  const markSelfPresent = async (teamId: string, eventId?: string, dateStr?: string) => {
    const d = dateStr ?? today();
    const key = eventId ? eventTeamKey(eventId, teamId, dateStr) : teamId;
    setSubmitting((s) => ({ ...s, [key]: true }));
    try {
      const headers = await getAuthHeaders();
      const body: { teamId: string; date: string; memberSelf: boolean; eventId?: string; lat?: number; lng?: number } = {
        teamId,
        date: d,
        memberSelf: true,
      };
      if (eventId) body.eventId = eventId;
      if (venueRequired && coords) {
        body.lat = coords.lat;
        body.lng = coords.lng;
      }
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (res.ok) {
        setMarked((m) => ({ ...m, [key]: true }));
      } else {
        setLocationError(data.error || "Failed to mark attendance.");
      }
    } finally {
      setSubmitting((s) => ({ ...s, [key]: false }));
    }
  };

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold text-stone-900 dark:text-white">Mark your attendance</h1>
      <p className="mb-4 text-sm text-stone-600 dark:text-stone-400">
        Mark your attendance for event days. You can only mark yourself present for the teams you belong to. No future dates.
      </p>

      {pendingEvents.length > 0 && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/30">
          <p className="mb-2 font-medium text-amber-900 dark:text-amber-200">
            You have pending attendance to mark
          </p>
          <ul className="space-y-1">
            {pendingEvents.map((ev) => (
              <li key={ev.eventId}>
                <div className="font-medium text-amber-900 dark:text-amber-200">{ev.eventName}</div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {ev.dates.map((d) => (
                    <Link
                      key={d}
                      href={`/dashboard/attendance?eventId=${encodeURIComponent(ev.eventId)}&date=${encodeURIComponent(
                        d
                      )}`}
                      className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-100"
                    >
                      {formatDay(d, { relative: true })}
                    </Link>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {focusedEvent && urlDate && (
        <div className="mb-6">
          <p className="mb-1 font-medium text-stone-900 dark:text-white">{focusedEvent.name}</p>
          <p className="mb-4 text-sm text-stone-500 dark:text-stone-400">
            Checking in for <span className="font-medium text-stone-700 dark:text-stone-300">{formatDay(urlDate, { relative: true })}</span>
          </p>
          <p className="mb-4 text-sm text-stone-500 dark:text-stone-400">Mark attendance for your team(s) on this day:</p>
          {focusedEventTeams.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">You are not in any team for this event.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {focusedEventTeams.map((t) => {
                const key = eventTeamKey(focusedEvent.id, t.id, urlDate);
                return (
                  <div
                    key={t.id}
                    className="flex flex-col rounded-xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-600 dark:bg-stone-800"
                  >
                    <p className="mb-3 font-medium text-stone-900 dark:text-white">{t.name}</p>
                    {marked[key] ? (
                      <p className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
                        <span className="inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />
                        Marked present
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => markSelfPresent(t.id, focusedEvent.id, urlDate)}
                        disabled={!canMark || submitting[key]}
                        className="mt-auto min-h-[44px] w-full rounded-lg bg-amber-600 px-4 py-3 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        {submitting[key] ? "Saving…" : "Mark present"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {venueRequired === true && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <p className="mb-2 text-sm font-medium text-amber-800 dark:text-amber-200">Location required</p>
          <p className="mb-3 text-sm text-amber-700 dark:text-amber-300">
            You must be at the venue to mark attendance. Allow location access when prompted.
          </p>
          {locationOk !== true && (
            <button
              type="button"
              onClick={requestLocation}
              className="min-h-[44px] rounded bg-amber-600 px-4 py-3 text-sm font-medium text-white hover:bg-amber-700"
            >
              Allow location &amp; check
            </button>
          )}
          {locationOk === true && (
            <p className="text-sm text-green-700 dark:text-green-400">Location allowed. You can mark attendance below.</p>
          )}
          {locationError && (
            <p className="mt-2 text-sm text-red-600 dark:text-red-400">{locationError}</p>
          )}
        </div>
      )}

      {venueRequired === false && (
        <p className="mb-4 text-sm text-stone-500">No location check is configured. You can mark attendance below.</p>
      )}

      <div className="space-y-4">
        {events.length > 0 ? (
          events.map((ev) => {
            const myTeamsInEvent = teams.filter(
              (t) => ev.teamIds.includes(t.id) && isInTeamForEvent(ev, t.id)
            );
            if (myTeamsInEvent.length === 0) return null;
            const allowedDates = getDatesInRange(ev.dateFrom, ev.dateTo).filter((d) => d <= today());
            const selectedDate = eventDateById[ev.id] && allowedDates.includes(eventDateById[ev.id])
              ? eventDateById[ev.id]
              : (allowedDates.includes(today()) ? today() : allowedDates[allowedDates.length - 1]);
            return (
              <Card key={ev.id} className="overflow-hidden">
                <p className="mb-2 font-medium text-stone-900 dark:text-white">{ev.name}</p>
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-sm text-stone-500 dark:text-stone-400">Choose a day (today or past) to mark attendance:</p>
                    <p className="mt-1 text-sm text-stone-700 dark:text-stone-300">
                      Checking in for <span className="font-medium">{formatDay(selectedDate, { relative: true })}</span>
                    </p>
                  </div>
                  <div className="min-w-[220px]">
                    <label className="mb-1 block text-xs text-stone-500 dark:text-stone-400">Day</label>
                    <select
                      value={selectedDate}
                      onChange={(e) => setEventDateById((p) => ({ ...p, [ev.id]: e.target.value }))}
                      className="w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                    >
                      {allowedDates.map((d) => (
                        <option key={d} value={d}>
                          {formatDay(d, { relative: true })}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {myTeamsInEvent.map((t) => {
                    const key = eventTeamKey(ev.id, t.id, selectedDate);
                    return (
                      <div
                        key={t.id}
                        className="flex flex-col rounded-lg border border-stone-200 bg-stone-50/50 p-4 dark:border-stone-600 dark:bg-stone-800/50"
                      >
                        <p className="mb-3 font-medium text-stone-900 dark:text-white">{t.name}</p>
                        {marked[key] ? (
                          <p className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
                            <span className="inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />
                            Marked present
                          </p>
                        ) : (
                          <button
                            type="button"
                            onClick={() => markSelfPresent(t.id, ev.id, selectedDate)}
                            disabled={!canMark || submitting[key]}
                            className="mt-auto min-h-[44px] w-full rounded-lg bg-amber-600 px-4 py-3 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                          >
                            {submitting[key] ? "Saving…" : "Mark present"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })
        ) : teams.length === 0 ? (
          <p className="text-sm text-stone-500">You are not in any team yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {teams.map((t) => (
              <div
                key={t.id}
                className="flex flex-col rounded-xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-600 dark:bg-stone-800"
              >
                <p className="mb-3 font-medium text-stone-900 dark:text-white">{t.name}</p>
                {marked[t.id] ? (
                  <p className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
                    <span className="inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />
                    Marked present for today
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => markSelfPresent(t.id)}
                    disabled={!canMark || submitting[t.id]}
                    className="mt-auto min-h-[44px] w-full rounded-lg bg-amber-600 px-4 py-3 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {submitting[t.id] ? "Saving…" : "Mark present today"}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {!canMark && venueRequired === true && (
        <p className="mt-4 text-sm text-stone-500">Enable location access above to mark attendance. Your events and teams are listed above; use &quot;Allow location &amp; check&quot; to unlock the buttons.</p>
      )}
    </div>
  );
}
