import { NextRequest, NextResponse } from "next/server";
import { addDays, dayOfWeekInAppTz, todayInAppTz } from "@/lib/dates";
import { attendanceQuery } from "@/lib/attendance";
import { db } from "@/lib/firebase-admin";
import { requireMember } from "@/lib/auth-server";

export async function GET(req: NextRequest) {
  const authResult = await requireMember(req);
  if (authResult.error) return authResult.error;
  const { me } = authResult;
  try {
    const myRole = me.role;
    const myId = me.id;

    const today = todayInAppTz();
    const rateFrom = addDays(today, -29);
    const [membersSnap2, teamsSnap, attendanceSnap, messagesSnap, eventsSnap, templatesSnap] = await Promise.all([
      db.collection("members").get(),
      db.collection("teams").get(),
      // Last 30 days, used for the attendance rate and "recent" lists.
      attendanceQuery({ from: rateFrom, to: today }).get(),
      db.collection("messages").orderBy("sentAt", "desc").limit(10).get(),
      db.collection("events").get(),
      db.collection("templates").get(),
    ]);

    const memberNameById = new Map<string, string>();
    membersSnap2.docs.forEach((doc) => {
      const d = doc.data();
      const name = (d.name as string) || [d.title, d.firstName, d.lastName].filter(Boolean).join(" ") || doc.id;
      memberNameById.set(doc.id, name);
    });
    const teamNameById = new Map<string, string>();
    teamsSnap.docs.forEach((doc) => {
      teamNameById.set(doc.id, (doc.data().name as string) || doc.id);
    });
    const eventNameById = new Map<string, string>();
    eventsSnap.docs.forEach((doc) => {
      eventNameById.set(doc.id, (doc.data().name as string) || doc.id);
    });
    const templateNameById = new Map<string, string>();
    templatesSnap.docs.forEach((doc) => {
      templateNameById.set(doc.id, (doc.data().name as string) || doc.id);
    });

    let totalMembers = membersSnap2.size;
    let totalTeams = teamsSnap.size;
    let attendanceRate: number | null = null;
    const recentAttendance = attendanceSnap.docs.slice(0, 5).map((d) => {
      const x = d.data();
      const teamId = x.teamId as string;
      const eventId = x.eventId as string | undefined;
      const presentIds = (x.presentIds as string[]) || [];
      const absentIds = (x.absentIds as string[]) || [];
      return {
        id: d.id,
        teamId,
        teamName: teamNameById.get(teamId) ?? "Team",
        date: x.date as string,
        submittedBy: x.submittedBy as string,
        submittedByName: memberNameById.get(x.submittedBy as string) ?? undefined,
        presentCount: presentIds.length,
        absentCount: absentIds.length,
        eventId: eventId || undefined,
        eventName: eventId ? eventNameById.get(eventId) : undefined,
      };
    });
    const recentMessages = messagesSnap.docs.map((d) => {
      const x = d.data();
      const templateId = x.templateId as string;
      const channels = (x.channels as string[]) || [];
      const createdBy = x.createdBy as string;
      return {
        id: d.id,
        sentAt: x.sentAt as number,
        recipientCount: (x.recipientIds as string[]).length,
        templateName: templateNameById.get(templateId) ?? "Message",
        channels,
        createdBy,
        createdByName: memberNameById.get(createdBy) ?? undefined,
      };
    });

    let leadTeamIds: string[] = [];
    if (myRole === "admin") {
      leadTeamIds = teamsSnap.docs
        .filter((t) => {
          const x = t.data();
          return x.leaderId === myId || x.leader2Id === myId;
        })
        .map((t) => t.id);
      totalTeams = leadTeamIds.length;
      const myLeadMemberIds = new Set<string>();
      for (const tid of leadTeamIds) {
        const t = teamsSnap.docs.find((d) => d.id === tid);
        if (t) (t.data().memberIds as string[]).forEach((id) => myLeadMemberIds.add(id));
      }
      totalMembers = myLeadMemberIds.size;
    }

    const todayDocs = attendanceSnap.docs.filter((d) => d.data().date === today);
    const submittedTeamIdsToday = new Set(todayDocs.map((d) => d.data().teamId as string));
    const teamsToRemind =
      myRole === "super_admin"
        ? teamsSnap.docs.map((t) => t.id).filter((tid) => !submittedTeamIdsToday.has(tid))
        : leadTeamIds.filter((tid) => !submittedTeamIdsToday.has(tid));
    const teamsWithoutAttendanceToday = teamsToRemind.length;

    const attendanceDocs = attendanceSnap.docs;
    if (attendanceDocs.length > 0) {
      let totalPresent = 0;
      let totalExpected = 0;
      for (const d of attendanceDocs) {
        const x = d.data();
        const present = (x.presentIds as string[]).length;
        const absent = (x.absentIds as string[]).length;
        totalPresent += present;
        totalExpected += present + absent;
      }
      attendanceRate = totalExpected > 0 ? Math.round((totalPresent / totalExpected) * 100) : null;
    }

    // ——— What's happening today ———
    const eventsToday = eventsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as { name?: string; dateFrom?: string; dateTo?: string; teamIds?: string[] }) }))
      .filter((e) => {
        const from = (e.dateFrom || "").slice(0, 10);
        const to = (e.dateTo || "").slice(0, 10);
        return from && to && from <= today && today <= to;
      })
      .map((e) => ({
        id: e.id,
        name: e.name || "Event",
        dateFrom: (e.dateFrom || "").slice(0, 10),
        dateTo: (e.dateTo || "").slice(0, 10),
        teamIds: Array.isArray(e.teamIds) ? e.teamIds : [],
      }));

    const dow = dayOfWeekInAppTz();
    const teamInfo = (tid: string) => {
      const t = teamsSnap.docs.find((d) => d.id === tid);
      const x = t?.data() ?? {};
      return {
        id: tid,
        name: (x.name as string) || "Team",
        memberNames: ((x.memberIds as string[]) || []).map((id) => memberNameById.get(id)).filter(Boolean) as string[],
        leaderNames: [x.leaderId, x.leader2Id].filter(Boolean).map((id) => memberNameById.get(id as string)).filter(Boolean) as string[],
      };
    };
    const wrapUpToday = teamsSnap.docs
      .filter((t) => t.data().isWrapUp === true && t.data().dayOfWeek === dow)
      .map((t) => teamInfo(t.id));

    // Teams whose attendance matters today: an admin's own teams, or (super admin) teams in
    // today's events plus today's wrap-up team.
    const todayTeamIds =
      myRole === "admin"
        ? leadTeamIds
        : [...new Set([...eventsToday.flatMap((e) => e.teamIds), ...wrapUpToday.map((t) => t.id)])];
    const todayTeams = todayTeamIds
      .map((tid) => {
        const rec = todayDocs.find((d) => d.data().teamId === tid);
        const x = rec?.data();
        const ev = eventsToday.find((e) => e.teamIds.includes(tid));
        return {
          id: tid,
          name: teamNameById.get(tid) ?? "Team",
          eventId: ev?.id ?? null,
          marked: !!rec,
          presentCount: x ? ((x.presentIds as string[]) || []).length : 0,
          absentCount: x ? ((x.absentIds as string[]) || []).length : 0,
          memberCount: ((teamsSnap.docs.find((d) => d.id === tid)?.data().memberIds as string[]) || []).length,
        };
      })
      .sort((a, b) => Number(a.marked) - Number(b.marked) || a.name.localeCompare(b.name));

    return NextResponse.json({
      today,
      totalMembers,
      totalTeams,
      attendanceRate,
      attendanceRateDays: 30,
      recentAttendance,
      recentMessages,
      teamsWithoutAttendanceToday,
      eventsToday: eventsToday.map(({ teamIds, ...e }) => ({ ...e, teamCount: teamIds.length })),
      wrapUpToday,
      todayTeams,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
