"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { getAuthHeaders } from "@/lib/api";
import { formatDay, formatDayRange, getDatesInRange, today } from "@/lib/dates";
import Link from "next/link";
import { Button, ButtonLink, EmptyState, PageHeader, SkeletonRows } from "@/components/ui";
import { getWeekdaysInRange as getWeekdaysInRangeUtil } from "@/lib/default-teams";
import type { Event as EventType } from "@/types";
import type { Team } from "@/types";

function getDatesInRangeFromEvent(ev: EventType): string[] {
  return getDatesInRange(ev.dateFrom, ev.dateTo);
}

export default function EventsPage() {
  const router = useRouter();
  const { profile } = useAuth();
  const [events, setEvents] = useState<EventType[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: "",
    dateFrom: "",
    dateTo: "",
    teamIds: [] as string[],
  });
  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [eventMenu, setEventMenu] = useState<{ event: EventType; date: string; x: number; y: number } | null>(null);

  const isSuperAdmin = profile?.role === "super_admin";
  const isAdmin = profile?.role === "admin";
  const isMember = profile?.role === "member";
  const canManageAttendance = isSuperAdmin || isAdmin;

  const fetchAllEvents = useCallback(async () => {
    const headers = await getAuthHeaders();
    const res = await fetch("/api/events?limit=100", { headers });
    if (res.ok) {
      const d = await res.json();
      setEvents(d.events ?? []);
    }
  }, []);

  useEffect(() => {
    if (!profile) return;
    const run = async () => {
      const headers = await getAuthHeaders();
      const [eventsRes, teamsRes] = await Promise.all([
        fetch("/api/events?limit=100", { headers }),
        fetch("/api/teams", { headers }),
      ]);
      if (eventsRes.ok) {
        const d = await eventsRes.json();
        setEvents(d.events ?? []);
      }
      if (teamsRes.ok) {
        const d = await teamsRes.json();
        setTeams(d.teams ?? []);
      }
      setLoading(false);
    };
    run();
  }, [profile?.id]);

  const regularTeams = teams.filter((t) => !t.isWrapUp);
  const wrapUpTeams = teams.filter((t) => t.isWrapUp);
  const weekdaysInRange: number[] =
    form.dateFrom && form.dateTo
      ? getWeekdaysInRangeUtil(new Date(form.dateFrom), new Date(form.dateTo))
      : [];
  const wrapUpTeamsForRange = wrapUpTeams.filter((t) =>
    t.dayOfWeek !== undefined ? weekdaysInRange.includes(t.dayOfWeek) : false
  );

  const toggleTeam = (id: string) => {
    setForm((f) => ({
      ...f,
      teamIds: f.teamIds.includes(id) ? f.teamIds.filter((x) => x !== id) : [...f.teamIds, id],
    }));
  };

  const submitEvent = async () => {
    if (!form.name.trim() || !form.dateFrom || !form.dateTo || !isSuperAdmin) return;
    setSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/events", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: form.name.trim(),
          dateFrom: form.dateFrom,
          dateTo: form.dateTo,
          teamIds: form.teamIds,
        }),
      });
      if (res.ok) {
        setForm({ name: "", dateFrom: "", dateTo: "", teamIds: [] });
        setShowForm(false);
        await fetchAllEvents();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const seedTeams = async () => {
    if (!isSuperAdmin) return;
    setSeeding(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/teams/seed", { method: "POST", headers });
      if (res.ok) {
        const teamsRes = await fetch("/api/teams", { headers });
        if (teamsRes.ok) {
          const data = await teamsRes.json();
          setTeams(data.teams ?? []);
        }
      }
    } finally {
      setSeeding(false);
    }
  };

  const monthStart = new Date(calendarMonth.year, calendarMonth.month, 1);
  const monthEnd = new Date(calendarMonth.year, calendarMonth.month + 1, 0);
  const startPad = monthStart.getDay();
  const totalDays = monthEnd.getDate();
  const prevMonth = () =>
    setCalendarMonth((m) => (m.month === 0 ? { year: m.year - 1, month: 11 } : { year: m.year, month: m.month - 1 }));
  const nextMonth = () =>
    setCalendarMonth((m) => (m.month === 11 ? { year: m.year + 1, month: 0 } : { year: m.year, month: m.month + 1 }));

  const goToThisMonth = () => {
    const d = new Date();
    setCalendarMonth({ year: d.getFullYear(), month: d.getMonth() });
  };

  const getEventsForDate = (dateStr: string) => {
    return events.filter((ev) => {
      const dates = getDatesInRangeFromEvent(ev);
      return dates.includes(dateStr);
    });
  };

  const handleEventClick = (e: React.MouseEvent, ev: EventType, dateStr: string) => {
    e.preventDefault();
    e.stopPropagation();
    setEventMenu({ event: ev, date: dateStr, x: e.clientX, y: e.clientY });
  };

  const closeMenu = () => setEventMenu(null);

  useEffect(() => {
    if (!eventMenu) return;
    const onDocClick = () => closeMenu();
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [eventMenu]);

  const goToEventDetail = (ev: EventType) => {
    closeMenu();
    router.push(`/dashboard/events/${ev.id}`);
  };

  const goToAttendance = (ev: EventType, dateStr: string) => {
    closeMenu();
    if (dateStr > today()) return;
    router.push(`/dashboard/attendance?eventId=${ev.id}&date=${dateStr}`);
  };

  const duplicateEvent = (ev: EventType) => {
    closeMenu();
    setForm({
      name: `${ev.name} (copy)`,
      dateFrom: ev.dateFrom?.slice(0, 10) ? ev.dateFrom.slice(0, 10) + "T00:00:00" : "",
      dateTo: ev.dateTo?.slice(0, 10) ? ev.dateTo.slice(0, 10) + "T23:59:59" : "",
      teamIds: [...(ev.teamIds ?? [])],
    });
    setShowForm(true);
  };

  const calendarDays: { dateStr: string | null; isCurrentMonth: boolean }[] = [];
  for (let i = 0; i < startPad; i++) {
    calendarDays.push({ dateStr: null, isCurrentMonth: false });
  }
  for (let d = 1; d <= totalDays; d++) {
    const date = new Date(calendarMonth.year, calendarMonth.month, d);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    calendarDays.push({
      dateStr: `${year}-${month}-${day}`,
      isCurrentMonth: true,
    });
  }

  const EventCalendar = () => {
    const todayStr = today();
    return (
      <div className="rounded-xl border border-line bg-surface p-3 md:p-4">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-[17px] font-semibold text-foreground">
            {new Date(calendarMonth.year, calendarMonth.month).toLocaleString("default", { month: "long", year: "numeric" })}
          </h2>
          <div className="flex gap-1">
            <Button variant="ghost" onClick={goToThisMonth} className="px-3">
              Today
            </Button>
            <Button variant="ghost" onClick={prevMonth} aria-label="Previous month" className="px-3">
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M15 6l-6 6 6 6" /></svg>
            </Button>
            <Button variant="ghost" onClick={nextMonth} aria-label="Next month" className="px-3">
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 6l6 6-6 6" /></svg>
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-stone-500 dark:text-stone-400">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-7 gap-1">
          {calendarDays.map((cell, i) => {
            if (!cell.dateStr) {
              return <div key={i} className="min-h-[52px] md:min-h-[80px]" />;
            }
            const dayEvents = getEventsForDate(cell.dateStr);
            const isToday = cell.dateStr === todayStr;
          return (
            <div
              key={i}
              className={`min-h-[52px] min-w-0 rounded-lg border p-1 md:min-h-[80px] ${
                isToday ? "border-primary" : "border-line"
              }`}
            >
              <div className="text-right text-sm font-medium text-stone-700 dark:text-stone-300">{cell.dateStr ? parseInt(cell.dateStr.split("-")[2], 10) : ""}</div>
              <div className="mt-1 space-y-0.5">
                {dayEvents.slice(0, 3).map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={(e) => handleEventClick(e, ev, cell.dateStr!)}
                    title={ev.name}
                    className="block w-full truncate rounded bg-stone-200 px-1 py-0.5 text-left text-[11px] font-medium text-stone-800 hover:bg-stone-300 dark:bg-stone-700 dark:text-stone-100 dark:hover:bg-stone-600 md:text-xs"
                  >
                    {ev.name}
                  </button>
                ))}
                {dayEvents.length > 3 && <div className="text-[11px] text-muted">{dayEvents.length - 3} more</div>}
              </div>
            </div>
          );
        })}
      </div>
      {eventMenu && (
        <div
          className="fixed z-50 min-w-[180px] rounded-lg border border-stone-200 bg-white py-2 shadow-lg dark:border-stone-700 dark:bg-stone-800"
          style={{ left: eventMenu.x, top: eventMenu.y }}
        >
          <button
            type="button"
            onClick={() => goToEventDetail(eventMenu.event)}
            className="block w-full px-4 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-700"
          >
            Open event
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => duplicateEvent(eventMenu.event)}
              className="block w-full px-4 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-700"
            >
              Duplicate event
            </button>
          )}
          {canManageAttendance && eventMenu.date <= todayStr && (
            <button
              type="button"
              onClick={() => goToAttendance(eventMenu.event, eventMenu.date)}
              className="block w-full px-4 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-700"
            >
              Attendance for {formatDay(eventMenu.date, { relative: true })}
            </button>
          )}
          {isMember && eventMenu.date <= todayStr && (
            <button
              type="button"
              onClick={() => goToAttendance(eventMenu.event, eventMenu.date)}
              className="block w-full px-4 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-700"
            >
              Check in for {formatDay(eventMenu.date, { relative: true })}
            </button>
          )}
        </div>
      )}
      </div>
    );
  };

  if (loading) {
    return (
      <div>
        <PageHeader title="Events" />
        <SkeletonRows rows={5} />
      </div>
    );
  }

  const todayStr = today();
  const byStart = [...events].sort((a, b) => a.dateFrom.localeCompare(b.dateFrom));
  const happeningNow = byStart.filter((e) => e.dateFrom.slice(0, 10) <= todayStr && todayStr <= e.dateTo.slice(0, 10));
  const upcoming = byStart.filter((e) => e.dateFrom.slice(0, 10) > todayStr);
  const past = byStart.filter((e) => e.dateTo.slice(0, 10) < todayStr).reverse();

  const EventRow = ({ ev, now }: { ev: EventType; now?: boolean }) => (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3 last:border-b-0">
      <Link href={`/dashboard/events/${ev.id}`} className="min-w-0 flex-1 hover:underline">
        <span className="block truncate text-[15px] font-medium text-foreground">{ev.name}</span>
        <span className="block text-[13px] text-muted">
          {formatDayRange(ev.dateFrom, ev.dateTo, todayStr)}, {ev.teamIds?.length ?? 0} teams
        </span>
      </Link>
      {now && (
        <ButtonLink
          href={`/dashboard/attendance?eventId=${ev.id}&date=${todayStr}`}
          variant={isMember ? "primary" : "secondary"}
        >
          {isMember ? "Check in" : "Mark attendance"}
        </ButtonLink>
      )}
    </li>
  );

  return (
    <div>
      <PageHeader
        title="Events"
        actions={
          isSuperAdmin && (
            <>
              {teams.length === 0 && (
                <Button onClick={seedTeams} disabled={seeding}>
                  {seeding ? "Adding teams…" : "Add default teams"}
                </Button>
              )}
              <Button variant={showForm ? "secondary" : "primary"} onClick={() => setShowForm(!showForm)}>
                {showForm ? "Cancel" : "Create event"}
              </Button>
            </>
          )
        }
      />

      {!showForm && (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-line bg-surface px-4 py-2">
            <h2 className="pt-2 text-[17px] font-semibold text-foreground">
              {happeningNow.length > 0 ? "Happening now" : "Coming up"}
            </h2>
            {happeningNow.length === 0 && upcoming.length === 0 ? (
              <div className="py-4">
                <EmptyState
                  title="No upcoming events"
                  body={isSuperAdmin ? "Create the next event so teams know when they're on." : "New events will show up here."}
                />
              </div>
            ) : (
              <ul>
                {happeningNow.map((ev) => (
                  <EventRow key={ev.id} ev={ev} now />
                ))}
                {(happeningNow.length > 0 ? upcoming.slice(0, 2) : upcoming.slice(0, 4)).map((ev) => (
                  <EventRow key={ev.id} ev={ev} />
                ))}
              </ul>
            )}
          </section>
          {past.length > 0 && (
            <section className="rounded-xl border border-line bg-surface px-4 py-2">
              <h2 className="pt-2 text-[17px] font-semibold text-foreground">Recent</h2>
              <ul>
                {past.slice(0, 4).map((ev) => (
                  <EventRow key={ev.id} ev={ev} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {showForm && isSuperAdmin && (
        <div className="mb-8 rounded-xl border border-line bg-surface p-4 md:p-6">
          <h2 className="mb-4 font-medium text-stone-900 dark:text-white">New event</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm text-stone-600 dark:text-stone-400">Event name</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
                placeholder="Ashara 1449H"
              />
            </div>
            <div />
            <div>
              <label className="mb-1 block text-sm text-stone-600 dark:text-stone-400">From (date)</label>
              <input
                type="date"
                value={form.dateFrom ? form.dateFrom.slice(0, 10) : ""}
                onChange={(e) => setForm((f) => ({ ...f, dateFrom: e.target.value ? e.target.value + "T00:00:00" : "" }))}
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-stone-600 dark:text-stone-400">To (date)</label>
              <input
                type="date"
                value={form.dateTo ? form.dateTo.slice(0, 10) : ""}
                onChange={(e) => setForm((f) => ({ ...f, dateTo: e.target.value ? e.target.value + "T23:59:59" : "" }))}
                className="w-full rounded border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-700 dark:text-white"
              />
            </div>
          </div>
          <div className="mt-4">
            <p className="mb-2 text-sm font-medium text-stone-700 dark:text-stone-300">Select teams for this event</p>
            {teams.length === 0 ? (
              <p className="text-sm text-stone-500">Seed default teams first or add teams from the Teams page.</p>
            ) : (
              <div className="flex flex-wrap gap-4">
                <div>
                  <p className="mb-1 text-xs font-medium text-stone-500 dark:text-stone-400">Regular teams</p>
                  <div className="flex flex-wrap gap-2">
                    {regularTeams.map((t) => (
                      <label key={t.id} className="flex cursor-pointer items-center gap-2 rounded border border-stone-200 px-2 py-1 text-sm dark:border-stone-600">
                        <input type="checkbox" checked={form.teamIds.includes(t.id)} onChange={() => toggleTeam(t.id)} />
                        {t.name}
                      </label>
                    ))}
                  </div>
                </div>
                {wrapUpTeamsForRange.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-medium text-stone-500 dark:text-stone-400">Wrap-up (by day in range)</p>
                    <div className="flex flex-wrap gap-2">
                      {wrapUpTeamsForRange.map((t) => (
                        <label key={t.id} className="flex cursor-pointer items-center gap-2 rounded border border-stone-200 px-2 py-1 text-sm dark:border-stone-600">
                          <input type="checkbox" checked={form.teamIds.includes(t.id)} onChange={() => toggleTeam(t.id)} />
                          {t.name}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={submitEvent}
            disabled={submitting || !form.name.trim() || !form.dateFrom || !form.dateTo}
            className="mt-4 rounded bg-amber-600 px-4 py-2 text-sm text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {submitting ? "Creating…" : "Create event"}
          </button>
        </div>
      )}

      <EventCalendar />
    </div>
  );
}
