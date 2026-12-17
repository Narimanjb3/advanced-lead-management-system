import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { followupLogs, leads } from "@/db/schema";
import { isUuid, normalizeDay } from "@/lib/jalali";
import { assert, getActor, lockedLead, logEvent, readBody, rejected, stageStatus, valueText } from "@/lib/server-crm";
import { leadTitle } from "@/types/crm";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getActor(req), { id } = await params;
    const body = await readBody(req);
    const outcome = valueText(body.callOutcome), stage = valueText(body.stageAtTime), notes = valueText(body.notes);
    const action = valueText(body.nextAction), date = valueText(body.nextActionDate), lost = valueText(body.lostReason);
    const normalizedDate = date ? normalizeDay(date) : null;
    assert(outcome.length > 0 && outcome.length <= 150, "نتیجه پیگیری را انتخاب کنید.", 400);
    assert(notes.length <= 8000 && action.length <= 2000 && stage.length <= 150 && lost.length <= 2000, "متن یکی از فیلدها بیش از حد طولانی است.", 400);
    assert(!date || normalizedDate, "تاریخ پیگیری معتبر نیست.", 400);
    assert(!normalizedDate || action, "برای تاریخ انتخاب‌شده اقدام بعدی را وارد کنید.", 400);
    const requestId = isUuid(body.requestId) ? body.requestId : crypto.randomUUID();
    const data = await db.transaction(async (tx) => {
      const current = await lockedLead(tx, actor, id);
      assert(current.status !== "archived", "پرونده بایگانی شده است.", 409);
      const nextStage = stage || current.contactStage;
      const status = stage ? stageStatus(stage) : current.status;
      assert(status !== "lost" || lost || current.lostReason, "دلیل از دست رفتن مشتری را ثبت کنید.", 400);
      assert(status !== "active" || !actor.settings.requireFollowupDate || normalizedDate, "طبق تنظیمات مدیرعامل، ثبت تاریخ اقدام بعدی الزامی است.", 400);
      const [record] = await tx.insert(followupLogs).values({ id: requestId, leadId: id, userId: actor.user.id, callOutcome: outcome, stageAtTime: nextStage, notes: notes || null, nextAction: action || null, nextActionDate: normalizedDate }).onConflictDoNothing().returning();
      if (!record) {
        const [existing] = await tx.select().from(followupLogs).where(eq(followupLogs.id, requestId));
        assert(existing?.leadId === id && existing.userId === actor.user.id, "شناسه گزارش تکراری است.", 409);
        return existing;
      }
      await tx.update(leads).set({ contactStage: nextStage, status, nextAction: action || null, nextActionDate: normalizedDate, lostReason: status === "lost" ? lost || current.lostReason : null, updatedAt: new Date() }).where(eq(leads.id, id));
      await logEvent(tx, actor, "report.create", "گزارش پیگیری ثبت شد", { leadId: id, detail: `${leadTitle(current)} · ${outcome}` });
      return record;
    });
    return Response.json({ data, message: "گزارش و برنامه پیگیری ثبت شد." }, { status: 201 });
  } catch (err) { return rejected(err); }
}
