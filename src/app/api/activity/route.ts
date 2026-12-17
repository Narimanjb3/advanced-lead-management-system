import { NextRequest } from "next/server";
import { and, count, desc, eq, inArray, like, or } from "drizzle-orm";
import { db } from "@/db";
import { activity, users } from "@/db/schema";
import { assert, getActor, pageValues, rejected } from "@/lib/server-crm";

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req);
    assert(actor.rights.reports);
    const p = req.nextUrl.searchParams;
    const work = p.get("kind");
    const conditions = [
      work === "excel" ? like(activity.kind, "excel.%") : work === "lead" ? like(activity.kind, "lead.%") : work === "report" ? eq(activity.kind, "report.create") :
        work === "admin" ? or(like(activity.kind, "team.%"), like(activity.kind, "settings.%")) : ["excel.import", "excel.sync", "excel.export"].includes(work || "") ? eq(activity.kind, work!) : undefined,
      !actor.rights.manage ? inArray(activity.kind, ["lead.create", "lead.edit", "lead.archive", "lead.restore", "lead.stage", "lead.assign", "report.create", "excel.import", "excel.sync", "excel.export"]) : undefined,
    ];
    const where = and(...conditions);
    const { page: requested, limit } = pageValues(p, 10, 40);
    const [{ total }] = await db.select({ total: count() }).from(activity).where(where);
    const totalPages = Math.max(1, Math.ceil(total / limit)), page = Math.min(requested, totalPages);
    const data = await db.select({ id: activity.id, kind: activity.kind, label: activity.label, detail: activity.detail, actorName: users.name, leadId: activity.leadId, meta: activity.meta, createdAt: activity.createdAt })
      .from(activity).leftJoin(users, eq(activity.actorId, users.id)).where(where).orderBy(desc(activity.createdAt), desc(activity.id)).limit(limit).offset((page - 1) * limit);
    return Response.json({ data, pagination: { page, limit, total, totalPages } });
  } catch (err) { return rejected(err); }
}
