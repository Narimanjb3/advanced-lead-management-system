import { NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { followupLogs, leads, users } from "@/db/schema";
import { isUuid } from "@/lib/jalali";
import { assert, assigneeId, checkCode, dataLock, getActor, leadFields, leadScope, lockedLead, logEvent, pageValues, readBody, rejected, selectLeads, stageStatus } from "@/lib/server-crm";
import { leadTitle } from "@/types/crm";

type Context = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    assert(isUuid(id), "پرونده پیدا نشد.", 404);
    const actor = await getActor(req);
    const [data] = await selectLeads().where(and(eq(leads.id, id), leadScope(actor))).limit(1);
    assert(data, "پرونده پیدا نشد.", 404);
    const { page, limit } = pageValues(req.nextUrl.searchParams, 20, 50);
    const found = await db.select({ id: followupLogs.id, callOutcome: followupLogs.callOutcome, stageAtTime: followupLogs.stageAtTime, notes: followupLogs.notes, nextAction: followupLogs.nextAction, nextActionDate: followupLogs.nextActionDate, createdAt: followupLogs.createdAt, userName: users.name })
      .from(followupLogs).leftJoin(users, eq(users.id, followupLogs.userId)).where(eq(followupLogs.leadId, id)).orderBy(desc(followupLogs.createdAt), desc(followupLogs.id)).limit(limit + 1).offset((page - 1) * limit);
    return Response.json({ data, followups: found.slice(0, limit), hasMore: found.length > limit });
  } catch (err) { return rejected(err); }
}

export async function PUT(req: NextRequest, { params }: Context) {
  try {
    const actor = await getActor(req), { id } = await params;
    const body = await readBody(req), fields = leadFields(body);
    const entry = await db.transaction(async (tx) => {
      await dataLock(tx);
      const current = await lockedLead(tx, actor, id);
      assert(current.status !== "archived", "ابتدا پرونده را از بایگانی بازگردانید.", 409);
      assert(!body.version || body.version === current.updatedAt.toISOString(), "پرونده هم‌زمان تغییر کرده است. آن را دوباره باز کنید.", 409);
      if (fields.trackingCode !== undefined && fields.trackingCode !== current.trackingCode) await checkCode(tx, fields.trackingCode, id);
      let assignedTo = current.assignedTo;
      if (Object.hasOwn(body, "assignedTo") && (body.assignedTo || null) !== current.assignedTo) {
        assert(actor.rights.assign);
        assignedTo = await assigneeId(tx, body.assignedTo);
      }
      const [updated] = await tx.update(leads).set({ ...fields, assignedTo, status: "contactStage" in fields ? stageStatus(fields.contactStage) : current.status, updatedAt: new Date() }).where(eq(leads.id, id)).returning();
      const assignment = assignedTo !== current.assignedTo;
      const [newOwner] = assignment && assignedTo ? await tx.select({ name: users.name }).from(users).where(eq(users.id, assignedTo)) : [];
      await logEvent(tx, actor, assignment ? "lead.assign" : "lead.edit", assignment ? "مسئول پرونده تغییر کرد" : "پرونده ویرایش شد", { leadId: id, detail: assignment ? `${leadTitle(updated)} ← ${newOwner?.name || "بدون مسئول"}` : leadTitle(updated) });
      return updated;
    });
    return Response.json({ data: entry, message: "تغییرات پرونده ذخیره شد." });
  } catch (err) { return rejected(err); }
}

// Archiving preserves the dossier UUID and history. Restore is available in the bulk/action API.
export async function DELETE(req: NextRequest, { params }: Context) {
  try {
    const actor = await getActor(req), { id } = await params;
    assert(actor.rights.archive);
    await db.transaction(async (tx) => {
      const current = await lockedLead(tx, actor, id);
      if (current.status === "archived") return;
      await tx.update(leads).set({ status: "archived", updatedAt: new Date() }).where(eq(leads.id, id));
      await logEvent(tx, actor, "lead.archive", "پرونده بایگانی شد", { leadId: id, detail: leadTitle(current) });
    });
    return Response.json({ message: "پرونده بایگانی شد و قابل بازیابی است." });
  } catch (err) { return rejected(err); }
}
