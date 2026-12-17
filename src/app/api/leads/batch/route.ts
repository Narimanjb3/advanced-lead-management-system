import { NextRequest } from "next/server";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { leads, users } from "@/db/schema";
import { isUuid } from "@/lib/jalali";
import { assert, assigneeId, filterQuery, getActor, logEvent, readBody, rejected, stageStatus, valueText } from "@/lib/server-crm";
import { entityTypes, priorities, stages, type EventKind } from "@/types/crm";

type Action = "assign" | "archive" | "restore" | "stage" | "priority" | "entity";
const labels: Record<Action, [EventKind, string]> = {
  assign: ["lead.assign", "تخصیص پرونده‌ها"], archive: ["lead.archive", "بایگانی پرونده‌ها"], restore: ["lead.restore", "بازیابی پرونده‌ها"],
  stage: ["lead.stage", "تغییر مرحله پرونده‌ها"], priority: ["lead.edit", "تغییر اولویت پرونده‌ها"], entity: ["lead.edit", "تغییر نوع شخصیت پرونده‌ها"],
};
export const maxBulk = 5000;

export async function POST(req: NextRequest) {
  try {
    const actor = await getActor(req);
    const body = await readBody(req);
    const action = valueText(body.action) as Action;
    const input = valueText(body.value);
    const rawIds = Array.isArray(body.ids) ? body.ids : [];
    const ids = [...new Set(rawIds.filter(isUuid))];
    const scopeParams = typeof body.filters === "string" && body.filters ? new URLSearchParams(body.filters) : null;
    assert(Object.hasOwn(labels, action), "عملیات انتخاب‌شده معتبر نیست.", 400);
    assert(rawIds.every(isUuid) && (ids.length > 0 || !!scopeParams), "پرونده‌های انتخاب‌شده معتبر نیستند.", 400);
    assert(ids.length <= maxBulk, `حداکثر ${maxBulk} پرونده در هر عملیات گروهی قابل تغییر است.`, 400);
    assert(["archive", "restore"].includes(action) ? actor.rights.archive : actor.rights.assign);
    const validStages = [...new Set([...stages, ...actor.settings.config.forms.contactStages])];
    const validPriorities = [...new Set([...priorities, ...actor.settings.config.forms.priorities])];
    if (action === "stage") assert(validStages.includes(input), "مرحله معتبر نیست.", 400);
    if (action === "priority") assert(validPriorities.includes(input), "اولویت معتبر نیست.", 400);
    if (action === "entity") assert(entityTypes.includes(input as "حقیقی" | "حقوقی"), "نوع شخصیت معتبر نیست.", 400);
    const where = scopeParams
      ? and(filterQuery(scopeParams, actor), ["archive", "restore"].includes(action) ? ne(leads.status, action === "restore" ? "archived" : "active") : undefined)
      : and(inArray(leads.id, ids), action === "restore" ? eq(leads.status, "archived") : action === "archive" ? ne(leads.status, "archived") : undefined);
    const count = await db.transaction(async (tx) => {
      const update: Partial<typeof leads.$inferInsert> = { updatedAt: new Date() };
      let ownerName: string | undefined;
      if (action === "assign") {
        update.assignedTo = await assigneeId(tx, input);
        if (update.assignedTo) [ownerName] = (await tx.select({ name: users.name }).from(users).where(eq(users.id, update.assignedTo))).map(({ name }) => name);
      }
      if (action === "archive") update.status = "archived";
      if (action === "stage") { update.contactStage = input; update.status = stageStatus(input); }
      if (action === "priority") update.priority = input;
      if (action === "entity") update.accountType = input;
      // Restored dossiers return to the status implied by their contact stage, computed in SQL.
      if (action === "restore") update.status = sql`case when ${leads.contactStage} = ${stages[5]} then 'won' when ${leads.contactStage} = ${stages[6]} then 'lost' else 'active' end` as unknown as string;
      const changed = await tx.update(leads).set(update).where(where).returning({ id: leads.id });
      if (!changed.length) return 0;
      await logEvent(tx, actor, ...labels[action], {
        leadId: changed.length === 1 ? changed[0].id : undefined,
        detail: `${new Intl.NumberFormat("fa-IR").format(changed.length)} پرونده${action === "assign" ? ` · ${ownerName || "بدون مسئول"}` : input ? ` · ${input}` : ""}${scopeParams ? " (کل نتایج فیلترشده)" : ""}`,
        meta: { count: changed.length, scope: scopeParams ? scopeParams.toString() : null, leads: changed.slice(0, 200).map((row) => row.id) },
      });
      return changed.length;
    });
    return Response.json({ count, message: count ? "عملیات گروهی ثبت شد." : "پرونده‌ای برای تغییر یافت نشد." });
  } catch (err) { return rejected(err); }
}
