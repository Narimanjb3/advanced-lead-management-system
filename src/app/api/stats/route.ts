import { NextRequest } from "next/server";
import { and, count, desc, eq, gte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { followupLogs, leads } from "@/db/schema";
import { getTodayJalali, tehranDay } from "@/lib/jalali";
import { getActor, leadScope, listOrder, rejected, scheduledCondition, selectLeads } from "@/lib/server-crm";

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req), scope = leadScope(actor);
    const days = Array.from({ length: 30 }, (_, index) => tehranDay(index - 29));
    const day = sql<string>`to_char((${followupLogs.createdAt} at time zone 'UTC') at time zone 'Asia/Tehran', 'YYYY-MM-DD')`;
    const today = getTodayJalali();
    const active = eq(leads.status, "active");
    const scopeWork = and(scope, active);
    const nonArchived = ne(leads.status, "archived");
    const totals = db.select({
      total: sql<number>`(count(*) filter (where ${nonArchived}))::int`,
      archived: sql<number>`(count(*) filter (where ${leads.status} = 'archived'))::int`,
      won: sql<number>`(count(*) filter (where ${leads.status} = 'won'))::int`,
      lost: sql<number>`(count(*) filter (where ${leads.status} = 'lost'))::int`,
      unassigned: sql<number>`(count(*) filter (where ${active} and ${leads.assignedTo} is null))::int`,
      today: sql<number>`(count(*) filter (where ${active} and ${scheduledCondition("today", today)}))::int`,
      overdue: sql<number>`(count(*) filter (where ${active} and ${scheduledCondition("overdue", today)}))::int`,
      upcoming: sql<number>`(count(*) filter (where ${active} and ${scheduledCondition("upcoming", today)}))::int`,
      undated: sql<number>`(count(*) filter (where ${active} and ${scheduledCondition("none", today)}))::int`,
    }).from(leads).where(scope);
    const [summary, stages, trend, reportCount, recent, todayQueue, overdueQueue, upcomingQueue] = await Promise.all([
      totals,
      db.select({ stage: leads.contactStage, count: count() }).from(leads).where(and(scope, nonArchived)).groupBy(leads.contactStage).orderBy(desc(count())),
      db.select({ day, count: count() }).from(followupLogs).innerJoin(leads, eq(leads.id, followupLogs.leadId))
        .where(and(scope, gte(followupLogs.createdAt, new Date(Date.parse(days[0]) - 86400000)))).groupBy(day),
      db.select({ total: count() }).from(followupLogs).innerJoin(leads, eq(leads.id, followupLogs.leadId)).where(scope),
      selectLeads().where(and(scope, nonArchived)).orderBy(...listOrder(false)).limit(5),
      selectLeads().where(and(scopeWork, scheduledCondition("today", today))).orderBy(...listOrder(true)).limit(4),
      selectLeads().where(and(scopeWork, scheduledCondition("overdue", today))).orderBy(...listOrder(true)).limit(4),
      selectLeads().where(and(scopeWork, scheduledCondition("upcoming", today))).orderBy(...listOrder(true)).limit(3),
    ]);
    const values = new Map(trend.map((row) => [row.day, row.count]));
    const queue = [todayQueue[0], overdueQueue[0], todayQueue[1], ...overdueQueue.slice(1), ...todayQueue.slice(2), ...upcomingQueue].filter(Boolean).slice(0, 4);
    return Response.json({ summary: { ...summary[0], reports: reportCount[0].total, todayDate: days.at(-1) }, stages, series: days.map((day) => ({ day, count: values.get(day) || 0 })), recent, queue });
  } catch (err) { return rejected(err); }
}
