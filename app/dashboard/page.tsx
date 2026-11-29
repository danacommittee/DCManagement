"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { getAuthHeaders } from "@/lib/api";
import { formatDay, formatDayRange } from "@/lib/dates";
import { ButtonLink, EmptyState, Panel, SkeletonRows, StatusPill } from "@/components/ui";

interface TodayTeam {
  id: string;
  name: string;
  eventId: string | null;
  marked: boolean;
  presentCount: number;
  absentCount: number;
  memberCount: number;
}

interface WrapUpTeam {
  id: string;
  name: string;
  memberNames: string[];
  leaderNames: string[];
}

interface DashboardData {
  today: string;
  totalMembers: number;
  totalTeams: number;
  attendanceRate: number | null;
  attendanceRateDays: number;
  recentMessages: {
    id: string;
    sentAt: number;
    recipientCount: number;
    templateName: string;
    channels: string[];
    createdByName?: string;
  }[];
  eventsToday: { id: string; name: string; dateFrom: string; dateTo: string; teamCount: number }[];
  wrapUpToday: WrapUpTeam[];
  todayTeams: TodayTeam[];
}

interface PendingAttendanceSummary {
  pendingTeams: { eventId: string; eventName: string; teamId: string; teamName: string; dates: string[] }[];
}

interface UpcomingEvent {
  id: string;
  name: string;
  dateFrom: string;
  dateTo: string;
}

const channelNames: Record<string, string> = { email: "email", sms: "text", push: "push", whatsapp: "WhatsApp" };

function dayOfEvent(from: string, to: string, today: string) {
  const ms = (d: string) => new Date(d + "T00:00:00Z").getTime();
  const day = Math.round((ms(today) - ms(from)) / 86400000) + 1;
  const total = Math.round((ms(to) - ms(from)) / 86400000) + 1;
  return total > 1 ? `Day ${day} of ${total}` : "Today only";
}

function attendanceHref(teamId: string, date: string, eventId?: string | null) {
  const p = new URLSearchParams({ teamId, date });
  if (eventId) p.set("eventId", eventId);
  return `/dashboard/attendance?${p.toString()}`;
}

export default function TodayPage() {
  const { profile } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingEvent[]>([]);
  const [scheduledCount, setScheduledCount] = useState(0);
  const [pending, setPending] = useState<PendingAttendanceSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (profile?.role === "member") router.replace("/dashboard/attendance");
  }, [profile?.role, router]);

  useEffect(() => {
    if (!profile || profile.role === "member") return;
    let cancelled = false;
    (async () => {
      const headers = await getAuthHeaders();
      const [dashRes, eventsRes, scheduleRes, pendingRes] = await Promise.all([
        fetch("/api/dashboard", { headers }),
        fetch("/api/events?upcoming=true&limit=5", { headers }),
        fetch("/api/messages/schedule", { headers }),
        fetch("/api/attendance/pending", { headers }),
      ]);
      if (cancelled) return;
      if (dashRes.ok) setData(await dashRes.json());
      else setFailed(true);
      if (eventsRes.ok) setUpcoming(((await eventsRes.json()).events ?? []) as UpcomingEvent[]);
      if (scheduleRes.ok) {
        const d = await scheduleRes.json();
        setScheduledCount(Array.isArray(d.scheduledMessages) ? d.scheduledMessages.length : 0);
      }
      if (pendingRes.ok) setPending(await pendingRes.json());
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [profile]);

  if (!profile || profile.role === "member") return null;

  if (failed && !data) {
    return (
      <EmptyState
        title="Today's summary didn't load"
        body="Check your connection, then reload the page."
        action={<ButtonLink href="/dashboard">Reload</ButtonLink>}
      />
    );
  }

  if (!data) {
    return (
      <div>
        <div className="mb-6 h-9 w-48 animate-pulse rounded-lg bg-stone-200/70 dark:bg-stone-800" />
        <SkeletonRows rows={6} />
      </div>
    );
  }

  const todayStr = data.today;
  const notMarked = data.todayTeams.filter((t) => !t.marked);
  const pastPending = (pending?.pendingTeams ?? [])
    .map((p) => ({ ...p, dates: p.dates.filter((d) => d < todayStr) }))
    .filter((p) => p.dates.length > 0);
  const pastPendingDays = pastPending.reduce((n, p) => n + p.dates.length, 0);
  const comingUp = upcoming.filter((e) => e.dateFrom.slice(0, 10) > todayStr).slice(0, 3);
  const event = data.eventsToday[0];

  return (
    <div className="space-y-6">
      {/* The one bold moment: what today is. */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <div className="min-w-0">
          <p className="text-[15px] text-muted">{formatDay(todayStr, { todayStr })}</p>
          <h1 className="mt-1 text-[30px] font-semibold leading-tight tracking-tight text-foreground md:text-[36px]">
            {event ? event.name : data.wrapUpToday.length > 0 ? `${data.wrapUpToday[0].name} tonight` : "No event today"}
          </h1>
          <p className="mt-1 text-[15px] text-muted">
            {event
              ? `${dayOfEvent(event.dateFrom, event.dateTo, todayStr)}, ${event.teamCount} teams`
              : data.wrapUpToday.length > 0
                ? "No event today. The wrap-up team stays after jaman."
                : "Nothing scheduled. Plan the next event from the calendar."}
            {data.eventsToday.length > 1 && `, plus ${data.eventsToday.length - 1} more event`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/dashboard/messages">Send message</ButtonLink>
          {!event && profile.role === "super_admin" && <ButtonLink href="/dashboard/events">Open calendar</ButtonLink>}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-6">
          <Panel
            title="Attendance today"
            actions={
              data.todayTeams.length > 0 && (
                <span className="text-[13px] text-muted tabular-nums">
                  {data.todayTeams.length - notMarked.length} of {data.todayTeams.length} {data.todayTeams.length === 1 ? "team" : "teams"} marked
                </span>
              )
            }
          >
            {data.todayTeams.length === 0 ? (
              <EmptyState
                title={profile.role === "admin" ? "You don't lead a team yet" : "No teams are on today"}
                body={
                  profile.role === "admin"
                    ? "Ask a super admin to make you a team lead."
                    : "Teams appear here when an event is running or a wrap-up team is on duty."
                }
                action={<ButtonLink href="/dashboard/attendance">Open attendance</ButtonLink>}
              />
            ) : (
              <ul className="-mx-2">
                {data.todayTeams.map((t) => (
                  <li key={t.id}>
                    <Link
                      href={attendanceHref(t.id, todayStr, t.eventId)}
                      className="flex min-h-[52px] items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-stone-100 dark:hover:bg-stone-800"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-medium text-foreground">{t.name}</span>
                        <span className="block text-[13px] text-muted tabular-nums">
                          {t.marked ? `${t.presentCount} present, ${t.absentCount} absent` : `${t.memberCount} people`}
                        </span>
                      </span>
                      {t.marked ? (
                        <StatusPill status="present">Marked</StatusPill>
                      ) : (
                        <span className="shrink-0 text-[15px] font-medium text-primary">Mark</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {data.wrapUpToday.map((w) => (
            <Panel key={w.id} title="On duty tonight">
              <p className="text-[15px] text-foreground">
                {w.memberNames.length > 0 ? w.memberNames.join(", ") : "No one is on this team yet."}
              </p>
              {w.leaderNames.length > 0 && (
                <p className="mt-2 text-[13px] text-muted">Led by {w.leaderNames.join(" and ")}</p>
              )}
            </Panel>
          ))}
        </div>

        <div className="min-w-0 space-y-6">
          {(pastPendingDays > 0 || scheduledCount > 0) && (
            <Panel title="Needs your attention">
              <ul className="space-y-4">
                {pastPending.slice(0, 4).map((p) => (
                  <li key={`${p.eventId}:${p.teamId}`}>
                    <p className="text-[15px] text-foreground">
                      {p.teamName}, {p.eventName}
                    </p>
                    <p className="mb-1.5 text-[13px] text-muted">Attendance not marked</p>
                    <div className="flex flex-wrap gap-1.5">
                      {p.dates.slice(0, 6).map((d) => (
                        <Link
                          key={d}
                          href={attendanceHref(p.teamId, d, p.eventId)}
                          className="inline-flex min-h-[32px] items-center rounded-full border border-line px-3 text-[13px] text-foreground hover:border-primary"
                        >
                          {formatDay(d, { relative: true, todayStr })}
                        </Link>
                      ))}
                      {p.dates.length > 6 && <span className="self-center text-[13px] text-muted">and {p.dates.length - 6} more</span>}
                    </div>
                  </li>
                ))}
                {scheduledCount > 0 && (
                  <li>
                    <Link href="/dashboard/messages" className="text-[15px] font-medium text-primary hover:underline">
                      {scheduledCount} scheduled {scheduledCount === 1 ? "message" : "messages"} waiting to send
                    </Link>
                  </li>
                )}
              </ul>
            </Panel>
          )}

          <Panel title="Coming up">
            {comingUp.length === 0 ? (
              <p className="text-[15px] text-muted">No upcoming events.</p>
            ) : (
              <ul className="-mx-2">
                {comingUp.map((ev) => (
                  <li key={ev.id}>
                    <Link
                      href={`/dashboard/events/${ev.id}`}
                      className="block rounded-lg px-2 py-2 hover:bg-stone-100 dark:hover:bg-stone-800"
                    >
                      <span className="block text-[15px] font-medium text-foreground">{ev.name}</span>
                      <span className="block text-[13px] text-muted">{formatDayRange(ev.dateFrom, ev.dateTo, todayStr)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={`Last ${data.attendanceRateDays} days`}>
            <dl className="grid grid-cols-3 gap-3">
              <div>
                <dt className="text-[13px] text-muted">Showed up</dt>
                <dd className="text-[22px] font-semibold tabular-nums text-foreground">
                  {data.attendanceRate != null ? `${data.attendanceRate}%` : "None yet"}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">{profile.role === "admin" ? "Your people" : "Members"}</dt>
                <dd className="text-[22px] font-semibold tabular-nums text-foreground">{data.totalMembers}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">{profile.role === "admin" ? "Your teams" : "Teams"}</dt>
                <dd className="text-[22px] font-semibold tabular-nums text-foreground">{data.totalTeams}</dd>
              </div>
            </dl>
            <Link href="/dashboard/reports" className="mt-4 inline-block text-[15px] font-medium text-primary hover:underline">
              Open reports
            </Link>
          </Panel>

          {data.recentMessages.length > 0 && (
            <Panel title="Recently sent">
              <ul className="space-y-3">
                {data.recentMessages.slice(0, 4).map((m) => (
                  <li key={m.id}>
                    <p className="text-[15px] text-foreground">{m.templateName}</p>
                    <p className="text-[13px] text-muted">
                      {m.recipientCount} people by {m.channels.map((c) => channelNames[c] ?? c).join(" and ") || "message"},{" "}
                      {formatDay(new Date(m.sentAt).toLocaleDateString("en-CA"), { relative: true, todayStr })}
                      {m.createdByName ? `, by ${m.createdByName}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
