import { NextRequest } from "next/server";
import { count, eq } from "drizzle-orm";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { isUuid } from "@/lib/jalali";
import { assert, assigneeId, checkCode, dataLock, filterQuery, getActor, leadFields, listOrder, logEvent, pageValues, rejected, selectLeads, selectionLimit, stageStatus, valueText } from "@/lib/server-crm";
import { leadTitle } from "@/types/crm";

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req);
    const p = req.nextUrl.searchParams;
    const where = filterQuery(p, actor);
    if (p.get("select") === "ids") {
      const found = await db.select({ id: leads.id }).from(leads).where(where).orderBy(...listOrder(p.has("queue"))).limit(selectionLimit + 1);
      return Response.json({ ids: found.slice(0, selectionLimit).map((row) => row.id), total: found.length, truncated: found.length > selectionLimit });
    }
    const { page: requested, limit } = pageValues(p);
    const [{ total }] = await db.select({ total: count() }).from(leads).where(where);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requested, totalPages);
    const data = await selectLeads().where(where).orderBy(...listOrder(p.has("queue"))).limit(limit).offset((page - 1) * limit);
    return Response.json({ data, pagination: { page, limit, total, totalPages } });
  } catch (err) { return rejected(err); }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await getActor(req);
    assert(actor.rights.create);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    assert(!!body && typeof body === "object" && !Array.isArray(body), "اطلاعات درخواست قابل خواندن نیست.", 400);
    const fields = leadFields(body as Record<string, unknown>, { derive: true });
    assert(Object.values(fields).some(Boolean), "حداقل یکی از فیلدهای پرونده را تکمیل کنید.", 400);

    const excelCfg = actor.settings.config.excel;
    const customId = valueText((body as Record<string, unknown>).id).toLowerCase();
    let id = crypto.randomUUID();
    if (customId) {
      assert(excelCfg.allowCustomUuidOnCreate, "ثبت UUID دستی در تنظیمات مدیرعامل غیرفعال است.", 403);
      assert(isUuid(customId), "قالب UUID اختصاصی معتبر نیست.", 400);
      id = customId;
    }

    const prefix = excelCfg.trackingPrefix || "LD-";
    const data = await db.transaction(async (tx) => {
      await dataLock(tx);
      if (customId) {
        const exists = await tx.select({ id: leads.id }).from(leads).where(eq(leads.id, id)).limit(1);
        assert(!exists.length, "این UUID قبلاً در یک پرونده دیگر ثبت شده است.", 409);
      }
      const code = fields.trackingCode ?? (excelCfg.autoGenerateTracking ? `${prefix}${id.slice(0, 8).toUpperCase()}` : null);
      await checkCode(tx, code);
      const assignedTo = await assigneeId(tx, (body as Record<string, unknown>).assignedTo);
      const [entry] = await tx.insert(leads).values({ ...fields, id, trackingCode: code, fullName: fields.fullName || "", status: stageStatus(fields.contactStage), assignedTo }).returning();
      await logEvent(tx, actor, "lead.create", "پرونده جدید ثبت شد", { leadId: id, detail: leadTitle(entry) });
      return entry;
    });
    return Response.json({ data, message: `پرونده ${leadTitle(data)} ثبت شد.` }, { status: 201 });
  } catch (err) { return rejected(err); }
}
