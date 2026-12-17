import { NextRequest } from "next/server";
import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { users, leads, followupLogs } from "@/db/schema";
import { getTodayJalali, isUuid } from "@/lib/jalali";
import { adminLock, assert, getActor, logEvent, readBody, rejected, scheduledCondition, valueText } from "@/lib/server-crm";
import { roles, type Role } from "@/types/crm";

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req);
    assert(actor.rights.reports);
    const [members, assigned, performed] = await Promise.all([
      db.select().from(users).orderBy(asc(users.createdAt), asc(users.name)),
      db.select({ id: leads.assignedTo, assigned: count(), overdue: sql<number>`(count(*) filter (where ${eq(leads.status, "active")} and ${scheduledCondition("overdue", getTodayJalali())}))::int` }).from(leads).where(ne(leads.status, "archived")).groupBy(leads.assignedTo),
      db.select({ id: followupLogs.userId, total: count() }).from(followupLogs).groupBy(followupLogs.userId),
    ]);
    const assignments = new Map(assigned.map((row) => [row.id, row]));
    const logs = new Map(performed.map((row) => [row.id, row.total]));
    return Response.json({ data: members.map((member) => ({ ...member, assignedCount: assignments.get(member.id)?.assigned || 0, overdueCount: assignments.get(member.id)?.overdue || 0, loggedCount: logs.get(member.id) || 0 })) });
  } catch (err) { return rejected(err); }
}

async function save(req: NextRequest, editing: boolean) {
  const actor = await getActor(req);
  assert(actor.rights.manage);
  const body = await readBody(req);
  const name = valueText(body.name), email = valueText(body.email).toLowerCase(), phone = valueText(body.phone), role = valueText(body.role) as Role;
  const status = body.status === "inactive" ? "inactive" : "active";
  assert(name.length > 1 && name.length <= 120, "نام عضو را وارد کنید.", 400);
  assert(email.length <= 200 && /^\S+@[^\s@]+\.[^\s@]+$/.test(email), "ایمیل عضو معتبر نیست.", 400);
  assert(Object.hasOwn(roles, role) && phone.length <= 50, "نقش یا شماره تماس معتبر نیست.", 400);
  const id = body.id;
  if (editing) assert(isUuid(id), "شناسه عضو معتبر نیست.", 400);
  const entry = await db.transaction(async (tx) => {
    await adminLock(tx);
    if (!editing) {
      const [created] = await tx.insert(users).values({ name, email, phone: phone || null, role, status }).returning();
      await logEvent(tx, actor, "team.create", "عضو تیم اضافه شد", { detail: `${name} · ${roles[role]}` });
      return created;
    }
    const [before] = await tx.select().from(users).where(eq(users.id, id as string)).for("update");
    assert(before, "عضو یافت نشد.", 404);
    if (before.role === "ceo" && before.status === "active" && (role !== "ceo" || status !== "active")) {
      const [{ total }] = await tx.select({ total: count() }).from(users).where(and(eq(users.role, "ceo"), eq(users.status, "active"), ne(users.id, before.id)));
      assert(total > 0, "سازمان باید حداقل یک مدیرعامل فعال داشته باشد.", 409);
    }
    const [member] = await tx.update(users).set({ name, email, phone: phone || null, role, status }).where(eq(users.id, before.id)).returning();
    let unassigned = 0;
    if (status === "inactive" && before.status !== "inactive") {
      const freed = await tx.update(leads).set({ assignedTo: null, updatedAt: new Date() }).where(and(eq(leads.assignedTo, before.id), eq(leads.status, "active")));
      unassigned = freed.rowCount ?? 0;
    }
    await logEvent(tx, actor, "team.edit", "پروفایل عضو تغییر کرد", { detail: `${name} · ${roles[role]} · ${status === "active" ? "فعال" : "غیرفعال"}`, meta: { unassigned, previousRole: before.role, role, status } });
    return member;
  });
  return Response.json({ data: entry, message: editing ? "تغییرات عضو ذخیره شد." : "عضو جدید اضافه شد." }, { status: editing ? 200 : 201 });
}
export async function POST(req: NextRequest) { try { return await save(req, false); } catch (err) { return rejected(err); } }
export async function PATCH(req: NextRequest) { try { return await save(req, true); } catch (err) { return rejected(err); } }
