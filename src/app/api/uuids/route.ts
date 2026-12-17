import { NextRequest } from "next/server";
import { and, count, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { followupLogs, leadComments, leads, users } from "@/db/schema";
import { isUuid, toLatin } from "@/lib/jalali";
import { assert, checkCode, dataLock, getActor, logEvent, pageValues, readBody, rejected, valueText } from "@/lib/server-crm";

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req);
    assert(actor.rights.manage || actor.rights.reports);
    const p = req.nextUrl.searchParams;
    const q = toLatin(valueText(p.get("search")).slice(0, 120));
    const term = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const onlyMissing = p.get("missing") === "true";

    const where = and(
      onlyMissing ? or(isNull(leads.trackingCode), eq(leads.trackingCode, "")) : undefined,
      q ? or(isUuid(q) ? eq(leads.id, q) : undefined, ilike(leads.trackingCode, term), ilike(leads.fullName, term), ilike(leads.companyName, term), ilike(leads.mobilePhone, term)) : undefined,
    );

    const { page: requested, limit } = pageValues(p, 12, 50);
    const [[totals], [userCount], [reportCount], [commentCount], [filteredTotal]] = await Promise.all([
      db.select({
        totalLeads: count(),
        missingTracking: sql<number>`(count(*) filter (where ${leads.trackingCode} is null or btrim(${leads.trackingCode}) = ''))::int`,
      }).from(leads),
      db.select({ totalUsers: count() }).from(users),
      db.select({ totalReports: count() }).from(followupLogs),
      db.select({ totalComments: count() }).from(leadComments),
      db.select({ total: count() }).from(leads).where(where),
    ]);

    const total = filteredTotal.total;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requested, totalPages);

    const data = await db
      .select({
        id: leads.id,
        trackingCode: leads.trackingCode,
        fullName: leads.fullName,
        companyName: leads.companyName,
        mobilePhone: leads.mobilePhone,
        accountType: leads.accountType,
        status: leads.status,
        updatedAt: leads.updatedAt,
      })
      .from(leads)
      .where(where)
      .orderBy(desc(leads.updatedAt), desc(leads.id))
      .limit(limit)
      .offset((page - 1) * limit);

    return Response.json({
      stats: {
        totalLeads: totals.totalLeads,
        missingTracking: totals.missingTracking,
        totalUsers: userCount.totalUsers,
        totalReports: reportCount.totalReports,
        totalComments: commentCount.totalComments,
        prefix: actor.settings.config.excel.trackingPrefix,
      },
      data,
      pagination: { page, limit, total, totalPages },
    });
  } catch (err) {
    return rejected(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await getActor(req);
    assert(actor.rights.manage);
    const body = await readBody(req);
    const action = valueText(body.action);
    const prefix = actor.settings.config.excel.trackingPrefix || "LD-";

    if (action === "generate") {
      const amount = Math.min(20, Math.max(1, Number.parseInt(String(body.count ?? "5"), 10) || 5));
      const items = Array.from({ length: amount }, () => {
        const uuid = crypto.randomUUID();
        return { uuid, trackingCode: `${prefix}${uuid.slice(0, 8).toUpperCase()}` };
      });
      return Response.json({ items });
    }

    if (action === "validate") {
      const candidate = valueText(body.uuid).toLowerCase();
      if (!isUuid(candidate)) {
        return Response.json({ valid: false, message: "قالب UUID v4 معتبر نیست (باید ۳۶ کاراکتر استاندارد باشد)." });
      }
      const [[lead], [user], [report], [comment]] = await Promise.all([
        db.select({ id: leads.id, title: leads.fullName, code: leads.trackingCode }).from(leads).where(eq(leads.id, candidate)).limit(1),
        db.select({ id: users.id, title: users.name }).from(users).where(eq(users.id, candidate)).limit(1),
        db.select({ id: followupLogs.id, leadId: followupLogs.leadId }).from(followupLogs).where(eq(followupLogs.id, candidate)).limit(1),
        db.select({ id: leadComments.id, leadId: leadComments.leadId }).from(leadComments).where(eq(leadComments.id, candidate)).limit(1),
      ]);
      if (lead) return Response.json({ valid: true, exists: true, entity: "lead", leadId: lead.id, message: `متعلق به پرونده «${lead.title || "بدون نام"}» (${lead.code || "بدون کد"})` });
      if (user) return Response.json({ valid: true, exists: true, entity: "user", message: `متعلق به عضو تیم «${user.title}»` });
      if (report) return Response.json({ valid: true, exists: true, entity: "report", leadId: report.leadId, message: "متعلق به یک گزارش پیگیری ثبت‌شده" });
      if (comment) return Response.json({ valid: true, exists: true, entity: "comment", leadId: comment.leadId, message: "متعلق به یک پیام در گفتگوی پرونده" });
      return Response.json({ valid: true, exists: false, message: "UUID معتبر و آزاد است (قابل استفاده برای ثبت پرونده جدید)." });
    }

    if (action === "backfill_tracking") {
      const updated = await db.transaction(async (tx) => {
        await dataLock(tx);
        const missing = await tx
          .select({ id: leads.id })
          .from(leads)
          .where(or(isNull(leads.trackingCode), eq(leads.trackingCode, "")))
          .limit(5000);
        if (!missing.length) return 0;
        for (const row of missing) {
          const code = `${prefix}${row.id.slice(0, 8).toUpperCase()}`;
          await tx.update(leads).set({ trackingCode: code, updatedAt: new Date() }).where(eq(leads.id, row.id));
        }
        await logEvent(tx, actor, "settings.edit", "تکمیل خودکار کدهای پیگیری", {
          detail: `${new Intl.NumberFormat("fa-IR").format(missing.length)} پرونده با پیشوند ${prefix}`,
          meta: { count: missing.length, prefix },
        });
        return missing.length;
      });
      return Response.json({ count: updated, message: updated ? `کد پیگیری برای ${new Intl.NumberFormat("fa-IR").format(updated)} پرونده ایجاد شد.` : "همه پرونده‌ها از قبل کد پیگیری دارند." });
    }

    if (action === "reassign_tracking") {
      const leadId = valueText(body.leadId);
      const trackingCode = valueText(body.trackingCode);
      assert(isUuid(leadId), "شناسه پرونده معتبر نیست.", 400);
      assert(trackingCode.length > 0 && trackingCode.length <= 120, "کد پیگیری معتبر وارد کنید.", 400);
      await db.transaction(async (tx) => {
        await dataLock(tx);
        await checkCode(tx, trackingCode, leadId);
        const [updated] = await tx.update(leads).set({ trackingCode, updatedAt: new Date() }).where(eq(leads.id, leadId)).returning({ id: leads.id });
        assert(updated, "پرونده پیدا نشد.", 404);
        await logEvent(tx, actor, "lead.edit", "اصلاح کد پیگیری پرونده", { leadId, detail: trackingCode });
      });
      return Response.json({ message: "کد پیگیری بروزرسانی شد." });
    }

    assert(false, "عملیات UUID نامعتبر است.", 400);
  } catch (err) {
    return rejected(err);
  }
}
