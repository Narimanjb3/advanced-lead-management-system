import { NextRequest } from "next/server";
import { asc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { leads, users } from "@/db/schema";
import { assert, getActor, rejected } from "@/lib/server-crm";
import { closeRate, parseReportFilters, REPORT_TZ, reportWindow, ReportInputError, type ReportData, type ReportMember } from "@/lib/reports";
import type { Role } from "@/types/crm";

// Development/parity implementation of GET /api/reports (the production contract is served by php-backend).
// Same parameters, same definitions and the same response shape as php-backend/src/reports.php.
export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req);
    assert(actor.rights.reports, "دسترسی به گزارش‌ها برای نقش فعلی فعال نیست.");
    let filters;
    try {
      filters = parseReportFilters(req.nextUrl.searchParams);
    } catch (err) {
      if (err instanceof ReportInputError) return Response.json({ error: err.message }, { status: 400 });
      throw err;
    }
    const win = reportWindow(filters);
    const clauses: SQL[] = [sql`l.status <> 'archived'`];
    if (filters.assignedTo === "unassigned") clauses.push(sql`l.assigned_to is null`);
    else if (filters.assignedTo !== "all") clauses.push(sql`l.assigned_to = ${filters.assignedTo}::uuid`);
    if (filters.status !== "all") clauses.push(sql`l.status = ${filters.status}`);
    const base = sql.join(clauses, sql` and `);
    const leadRange = sql`l.created_at >= ${win.start} and l.created_at < ${win.stop}`;
    const logRange = sql`f.created_at >= ${win.start} and f.created_at < ${win.stop}`;
    const rows = async <T,>(query: SQL) => (await db.execute(query)).rows as T[];

    const [totalsRow] = await rows<Record<string, number>>(sql`select count(*)::int as leads,
        coalesce(sum(case when l.status='active' then 1 else 0 end),0)::int as active,
        coalesce(sum(case when l.status='won' then 1 else 0 end),0)::int as won,
        coalesce(sum(case when l.status='lost' then 1 else 0 end),0)::int as lost,
        coalesce(sum(case when l.assigned_to is null then 1 else 0 end),0)::int as unassigned
      from leads l where ${base} and ${leadRange}`);
    const [reportsRow] = await rows<{ count: number }>(sql`select count(*)::int as count from followup_logs f join leads l on l.id=f.lead_id where ${base} and ${logRange}`);
    const stageRows = await rows<{ stage: string | null; count: number }>(sql`select l.contact_stage as stage, count(*)::int as count from leads l where ${base} and ${leadRange} group by l.contact_stage`);
    const outcomeRows = await rows<{ outcome: string; count: number }>(sql`select f.call_outcome as outcome, count(*)::int as count from followup_logs f join leads l on l.id=f.lead_id where ${base} and ${logRange} group by f.call_outcome order by count desc limit 20`);
    const dayRows = await rows<{ day: string; count: number }>(sql`select to_char(f.created_at + interval '210 minutes', 'YYYY-MM-DD') as day, count(*)::int as count from followup_logs f join leads l on l.id=f.lead_id where ${base} and ${logRange} group by day`);
    const assigneeRows = await rows<{ userId: string | null; leads: number; won: number; lost: number }>(sql`select l.assigned_to::text as "userId", count(*)::int as leads,
        sum(case when l.status='won' then 1 else 0 end)::int as won, sum(case when l.status='lost' then 1 else 0 end)::int as lost
      from leads l where ${base} and ${leadRange} group by l.assigned_to`);
    const reporterRows = await rows<{ userId: string | null; reports: number }>(sql`select f.user_id::text as "userId", count(*)::int as reports from followup_logs f join leads l on l.id=f.lead_id where ${base} and ${logRange} group by f.user_id`);
    const people = await db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(eq(users.status, "active")).orderBy(asc(users.name)).limit(200);

    const byAssignee = new Map(assigneeRows.map((row) => [row.userId ?? "", row]));
    const byReporter = new Map(reporterRows.map((row) => [row.userId ?? "", row.reports]));
    const memberRow = (userId: string | null, name: string, role: Role | null): ReportMember => {
      const assigned = byAssignee.get(userId ?? "");
      const won = assigned?.won ?? 0;
      const lost = assigned?.lost ?? 0;
      return { userId, name, role, leads: assigned?.leads ?? 0, won, lost, reports: byReporter.get(userId ?? "") ?? 0, closeRate: closeRate(won, lost) };
    };
    const members: ReportMember[] = people
      .filter((person) => filters.assignedTo === "all" || filters.assignedTo === "unassigned" || filters.assignedTo === person.id)
      .map((person) => memberRow(person.id, person.name, person.role as Role));
    if (filters.assignedTo === "all" || filters.assignedTo === "unassigned") members.push(memberRow(null, "بدون مسئول", null));

    const dayCounts = new Map(dayRows.map((row) => [row.day, row.count]));
    const series: ReportData["series"] = [];
    const start = new Date(`${filters.from}T00:00:00Z`);
    const end = new Date(`${filters.to}T00:00:00Z`);
    for (let time = start.getTime(); time <= end.getTime(); time += 86_400_000) {
      const day = new Date(time).toISOString().slice(0, 10);
      series.push({ day, count: dayCounts.get(day) ?? 0 });
    }

    const won = totalsRow?.won ?? 0;
    const lost = totalsRow?.lost ?? 0;
    const leadCount = totalsRow?.leads ?? 0;
    const stageCounts = new Map(stageRows.map((row) => [row.stage ?? "", row.count]));
    const funnel = [...stageCounts].map(([stage, count]) => ({ stage: stage === "" ? null : stage, count }));
    const data: ReportData = {
      range: { from: filters.from, to: filters.to, timezone: REPORT_TZ },
      filters: { assignedTo: filters.assignedTo, status: filters.status },
      empty: leadCount === 0 && (reportsRow?.count ?? 0) === 0,
      totals: { leads: leadCount, active: totalsRow?.active ?? 0, won, lost, unassigned: totalsRow?.unassigned ?? 0, reports: reportsRow?.count ?? 0, closeRate: closeRate(won, lost) },
      funnel,
      outcomes: outcomeRows.map((row) => ({ outcome: row.outcome, count: row.count })),
      series,
      members,
      definitions: {
        leads: "پرونده‌های ایجادشده در بازه (بایگانی‌شده‌ها حذف می‌شوند).",
        active: "پرونده‌های بازه با وضعیت فعال در لحظه گزارش.",
        "won, lost": "پرونده‌های بازه با وضعیت «عقد قرارداد» یا «از دست رفته» در لحظه گزارش.",
        closeRate: "won ÷ (won + lost). اگر مجموع صفر باشد مقدار null است.",
        reports: "گزارش‌های پیگیری ثبت‌شده در بازه برای پرونده‌های دارای همین فیلترها.",
        funnel: "مرحله ارتباط فعلی پرونده‌های ایجادشده در بازه (تصویر لحظه‌ای، نه تاریخچه تغییرات).",
        members: "عملکرد هر کارشناس فعال: پرونده‌های بازه به مسئول فعلی و گزارش‌های ثبت‌شده توسط او.",
        empty: "true یعنی در بازه و فیلترهای انتخابی هیچ پرونده یا گزارشی وجود ندارد.",
      },
    };
    return Response.json(data);
  } catch (err) {
    return rejected(err);
  }
}
