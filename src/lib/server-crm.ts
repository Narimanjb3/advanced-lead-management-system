import { NextRequest } from "next/server";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { activity, crmSettings, leads, trackingIdentity, users } from "@/db/schema";
import { initializeDemo } from "@/db/demo";
import { getTodayJalali, isUuid, mobileKey, normalizeDay, toLatin, trackingKey } from "@/lib/jalali";
import { columns, defaultSettings, entityField, entityTypes, mergeConfig, roleRights, stages, type EventKind, type Field, type Role, type Settings, type WorkspaceConfig } from "@/types/crm";

export class UserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function rejected(err: unknown) {
  if (err instanceof UserError) return Response.json({ error: err.message }, { status: err.status });
  const e = err as { code?: string; cause?: { code?: string } } | null;
  if ((e?.code ?? e?.cause?.code) === "23505") return Response.json({ error: "این مقدار پیش‌تر ثبت شده است." }, { status: 409 });
  console.error("DOT CRM request failed:", err instanceof Error ? err.name : String(err));
  return Response.json({ error: "عملیات انجام نشد. دوباره تلاش کنید." }, { status: 500 });
}
export const assert = (condition: unknown, message = "برای این عملیات دسترسی ندارید.", status = 403) => { if (!condition) throw new UserError(message, status); };
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserError("اطلاعات درخواست قابل خواندن نیست.");
  return body as Record<string, unknown>;
}
export const valueText = (value: unknown) => typeof value === "string" ? value.trim().replace(/\x00/g, "") : "";
export function settingsOnly(s: typeof crmSettings.$inferSelect): Settings {
  return {
    managerCanImport: s.managerCanImport,
    managerCanSync: s.managerCanSync,
    managerCanExport: s.managerCanExport,
    managerCanArchive: s.managerCanArchive,
    requireFollowupDate: s.requireFollowupDate,
    config: mergeConfig(s.config as Partial<WorkspaceConfig> | null),
  };
}
export async function readSettings() {
  const [saved] = await db.select().from(crmSettings).where(eq(crmSettings.id, "workspace"));
  return saved ? settingsOnly(saved) : defaultSettings;
}
export const sessionCookie = "dot_crm_profile";
const activeMember = eq(users.status, "active");
export async function getActor(req: NextRequest) {
  if (process.env.NODE_ENV === "production") throw new UserError("Secure authentication is not configured; production access is disabled.", 503);
  const requestedProfile = req.cookies.get(sessionCookie)?.value;
  const chosen = isUuid(requestedProfile) ? and(activeMember, eq(users.id, requestedProfile)) : and(activeMember, eq(users.role, "ceo"));
  const [found, settings] = await Promise.all([db.select().from(users).where(chosen).orderBy(asc(users.createdAt)).limit(1), readSettings()]);
  let user = found[0];
  if (!user) {
    await initializeDemo();
    [user] = await db.select().from(users).where(and(activeMember, eq(users.role, "ceo"))).orderBy(asc(users.createdAt)).limit(1);
  }
  if (!user) throw new UserError("پروفایل فعال یافت نشد.", 401);
  return { user, settings, rights: roleRights(user.role as Role, settings) };
}
export type Actor = Awaited<ReturnType<typeof getActor>>;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function logEvent(client: Tx | typeof db, actor: Actor, kind: EventKind, label: string, options?: { detail?: string; leadId?: string; meta?: Record<string, unknown> }) {
  return client.insert(activity).values({ kind, label, detail: options?.detail, actorId: actor.user.id, leadId: options?.leadId, meta: options?.meta });
}
export const dataLock = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(4369241)`);
export const adminLock = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(4369242)`);
export const leadScope = (actor: Actor) => actor.user.role === "sales_rep" ? eq(leads.assignedTo, actor.user.id) : undefined;
export const stageStatus = (stage?: string | null) => stage === stages[5] ? "won" : stage === stages[6] ? "lost" : "active";
export const projectFields = getTableColumns(leads);
export const leadProjection = { ...projectFields, assigneeName: users.name };
export function selectLeads() { return db.select(leadProjection).from(leads).leftJoin(users, eq(leads.assignedTo, users.id)); }
export const validDue = sql<boolean>`${leads.nextActionDate} ~ '^(13|14|15)[0-9]{2}/(0[1-9]|1[0-2])/(0[1-9]|[12][0-9]|3[01])$'`;
export function scheduledCondition(mode: string | null, today = getTodayJalali()) {
  if (mode === "none") return sql<boolean>`(${leads.nextActionDate} is null or not (${validDue}))`;
  if (mode === "today") return eq(leads.nextActionDate, today);
  if (mode === "overdue") return and(validDue, sql`${leads.nextActionDate} < ${today}`);
  if (mode === "upcoming") return and(validDue, sql`${leads.nextActionDate} > ${today}`);
  return undefined;
}
export const entityOf = (value: unknown, company?: string | null) => {
  const given = valueText(value);
  if (given) {
    if (given === entityTypes[0] || given === entityTypes[1]) return given;
    throw new UserError(`«${entityField[1]}» باید ${entityTypes[0]} یا ${entityTypes[1]} باشد.`);
  }
  return valueText(company) ? entityTypes[1] : entityTypes[0];
};

export const selectionLimit = 2000;
const pickMany = (params: URLSearchParams, key: string, allowed?: readonly string[]) => {
  const values = [...new Set(params.getAll(key).flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean))];
  if (allowed && values.some((value) => !allowed.includes(value))) throw new UserError("مقدار فیلتر انتخاب‌شده معتبر نیست.");
  return values;
};

export function listWhere(params: URLSearchParams, actor: Actor) {
  const scope = params.get("scope");
  const queue = params.get("queue");
  const q = toLatin(valueText(params.get("search")).slice(0, 150));
  const term = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const assignees = pickMany(params, "assignedTo");
  for (const value of assignees) if (value !== "unassigned" && !isUuid(value)) throw new UserError("مسئول انتخاب‌شده معتبر نیست.");
  const stagesFilter = pickMany(params, "stage");
  const prioritiesFilter = pickMany(params, "priority");
  const entities = pickMany(params, "accountType", [...entityTypes]);
  const scopeValues = pickMany(params, "scope");
  const effectiveScope = scopeValues[0] || scope;
  const statusList = scopeValues.filter((value) => ["won", "lost"].includes(value));
  const withoutEmpty = stagesFilter.filter((value) => value !== "__empty");
  return and(
    leadScope(actor), effectiveScope === "archive" ? eq(leads.status, "archived") : ne(leads.status, "archived"),
    assignees.includes("unassigned") || effectiveScope === "unassigned" ? isNull(leads.assignedTo) : undefined,
    assignees.filter((value) => value !== "unassigned").length ? inArray(leads.assignedTo, assignees.filter((value) => value !== "unassigned")) : undefined,
    statusList.length ? inArray(leads.status, statusList) : undefined,
    stagesFilter.includes("__empty") || withoutEmpty.length ? or(...[withoutEmpty.length ? inArray(leads.contactStage, withoutEmpty) : undefined, stagesFilter.includes("__empty") ? isNull(leads.contactStage) : undefined].filter(Boolean) as SQL[]) : undefined,
    prioritiesFilter.length ? inArray(leads.priority, prioritiesFilter) : undefined,
    entities.length ? inArray(leads.accountType, entities) : undefined,
    queue ? and(eq(leads.status, "active"), scheduledCondition(queue)) : undefined,
    q ? or(ilike(leads.fullName, term), ilike(leads.companyName, term), ilike(leads.trackingCode, term), ilike(leads.mobilePhone, term), ilike(leads.landlinePhone, term), ilike(leads.city, term), ilike(leads.neededProduct, term), ilike(leads.projectAddress, term), isUuid(q) ? eq(leads.id, q) : undefined) : undefined,
  );
}

export function filterQuery(params: URLSearchParams, actor: Actor) {
  const where = listWhere(params, actor);
  assert(where, "محدوده‌ای برای این عملیات مشخص نشده است.", 400);
  return where;
}
export function pageValues(p: URLSearchParams, defaultSize = 12, max = 100) {
  const limit = Math.min(max, Math.max(1, Number.parseInt(p.get("limit") ?? "", 10) || defaultSize));
  const page = Math.min(500_000, Math.max(1, Number.parseInt(p.get("page") ?? "", 10) || 1));
  return { page, limit };
}
export const listOrder = (queue: boolean): SQL[] => queue
  ? [sql`case when ${validDue} then ${leads.nextActionDate} end asc nulls last`, sql`case ${leads.priority} when 'فوری' then 0 when 'بالا' then 1 when 'متوسط' then 2 else 3 end`, desc(leads.updatedAt), asc(leads.id)]
  : [desc(leads.updatedAt), desc(leads.id)];

export type LeadChanges = Partial<Record<Field | "accountType", string | null>> & { fullName?: string };
export function leadFields(body: Record<string, unknown>, options: { derive?: boolean } = {}): LeadChanges {
  const output: Partial<Record<Field | "accountType", string | null>> = {};
  for (const [key, label] of columns) if (Object.hasOwn(body, key)) {
    if (body[key] != null && typeof body[key] !== "string") throw new UserError(`مقدار «${label}» معتبر نیست.`);
    const value = valueText(body[key]);
    if (value.length > (key === "trackingCode" ? 120 : 8000)) throw new UserError(`مقدار «${label}» بیش از حد طولانی است.`);
    output[key] = key === "fullName" ? value : key === "mobilePhone" ? (mobileKey(value) ?? (value || null)) : value || null;
    if (key === "nextActionDate" && value) {
      output[key] = normalizeDay(value);
      if (!output[key]) throw new UserError("تاریخ اقدام بعدی معتبر نیست؛ از قالب ۱۴۰۵/۰۱/۱۵ استفاده کنید.");
    }
  }
  if (options.derive || Object.hasOwn(body, "accountType") || output.companyName !== undefined) output.accountType = entityOf(body.accountType, output.companyName ?? null) as string;
  return output as LeadChanges;
}
export async function checkCode(tx: Tx, code?: string | null, current?: string) {
  const normalized = trackingKey(code);
  if (!normalized) return;
  const found = await tx.select({ id: leads.id }).from(leads).where(and(eq(trackingIdentity, normalized), current ? ne(leads.id, current) : undefined)).limit(1);
  if (found.length) throw new UserError("این کد پیگیری در یک پرونده دیگر ثبت شده است.", 409);
}
export async function assigneeId(tx: Tx, value: unknown) {
  if (value === null || value === "" || value === undefined) return null;
  if (!isUuid(value)) throw new UserError("مسئول پیگیری معتبر نیست.");
  const [member] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, value), activeMember));
  if (!member) throw new UserError("مسئول پیگیری باید از اعضای فعال باشد.");
  return member.id;
}
export async function lockedLead(tx: Tx, actor: Actor, id: string) {
  if (!isUuid(id)) throw new UserError("پرونده پیدا نشد.", 404);
  const [lead] = await tx.select().from(leads).where(and(eq(leads.id, id), leadScope(actor))).for("update");
  if (!lead) throw new UserError("پرونده پیدا نشد یا دسترسی ندارید.", 404);
  return lead;
}
