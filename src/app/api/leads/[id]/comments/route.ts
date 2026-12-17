import { NextRequest } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { leadComments, leads, users } from "@/db/schema";
import { isUuid } from "@/lib/jalali";
import { assert, getActor, leadScope, lockedLead, logEvent, pageValues, readBody, rejected, valueText } from "@/lib/server-crm";
import { roles, type Role } from "@/types/crm";

type Context = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Context) {
  try {
    const actor = await getActor(req), { id } = await params;
    assert(isUuid(id), "پرونده پیدا نشد.", 404);
    const [data] = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.id, id), leadScope(actor))).limit(1);
    assert(data, "پرونده پیدا نشد.", 404);
    const { limit } = pageValues(req.nextUrl.searchParams, 120, 200);
    const data2 = await db.select({ id: leadComments.id, leadId: leadComments.leadId, reportId: leadComments.reportId, body: leadComments.body, createdAt: leadComments.createdAt, userName: users.name, userRole: users.role })
      .from(leadComments).leftJoin(users, eq(users.id, leadComments.userId)).where(eq(leadComments.leadId, id)).orderBy(asc(leadComments.createdAt), asc(leadComments.id)).limit(limit);
    return Response.json({ data: data2 });
  } catch (err) { return rejected(err); }
}

export async function POST(req: NextRequest, { params }: Context) {
  try {
    const actor = await getActor(req), { id } = await params;
    const body = await readBody(req);
    const text = valueText(body.body), reportId = isUuid(body.reportId) ? body.reportId : null;
    assert(text.length > 0 && text.length <= 2000, "متن پیام را بنویسید (حداکثر ۲۰۰۰ کاراکتر).", 400);
    const data = await db.transaction(async (tx) => {
      await lockedLead(tx, actor, id);
      const [entry] = await tx.insert(leadComments).values({ leadId: id, userId: actor.user.id, reportId, body: text }).returning();
      await logEvent(tx, actor, "lead.comment", reportId ? "یادداشت روی گزارش ثبت شد" : "پیام در گفتگوی پرونده ثبت شد", { leadId: id, detail: text.slice(0, 120), meta: { reportId } });
      return entry;
    });
    return Response.json({ data: { ...data, userName: actor.user.name, userRole: actor.user.role as Role }, message: "پیام ثبت شد." }, { status: 201 });
  } catch (err) { return rejected(err); }
}

export const rolesIndex = roles;
