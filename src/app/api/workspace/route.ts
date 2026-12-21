import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { crmSettings, users } from "@/db/schema";
import { isUuid } from "@/lib/jalali";
import { adminLock, assert, getActor, logEvent, readBody, rejected, sessionCookie, settingsOnly } from "@/lib/server-crm";
import { defaultConfig, mergeConfig, themePalettes, type DensityMode, type RadiusMode, type ThemePreset, type WorkspaceConfig } from "@/types/crm";

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req);
    const profiles = await db.select({ id: users.id, name: users.name, role: users.role, status: users.status }).from(users).where(eq(users.status, "active")).orderBy(asc(users.createdAt), asc(users.name)).limit(200);
    return Response.json({ ...actor, profiles: profiles.map((user) => ({ ...user, email: "", phone: null })) });
  } catch (err) { return rejected(err); }
}

export async function POST(req: NextRequest) {
  try {
    if (process.env.NODE_ENV === "production") return Response.json({ error: "Secure authentication is not configured; production access is disabled." }, { status: 503 });
    const body = await readBody(req);
    const id = body.profileId;
    assert(isUuid(id), "پروفایل معتبر نیست.", 400);
    const [user] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, id as string), eq(users.status, "active")));
    assert(user, "پروفایل فعال یافت نشد.", 404);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(sessionCookie, user.id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 86400 * 30 });
    return response;
  } catch (err) { return rejected(err); }
}

type BoolKey = "managerCanImport" | "managerCanSync" | "managerCanExport" | "managerCanArchive" | "requireFollowupDate";
const boolKeys: BoolKey[] = ["managerCanImport", "managerCanSync", "managerCanExport", "managerCanArchive", "requireFollowupDate"];
const labels: Record<BoolKey, string> = { managerCanImport: "ورود فایل جدید", managerCanSync: "به‌روزرسانی با فایل", managerCanExport: "خروجی داده‌ها", managerCanArchive: "بایگانی و بازیابی", requireFollowupDate: "الزام تاریخ پیگیری" };

const cleanList = (list: unknown, max = 30) => {
  if (!Array.isArray(list)) return undefined;
  const cleaned = [...new Set(list.filter((item): item is string => typeof item === "string").map((s) => s.trim().slice(0, 80)).filter(Boolean))].slice(0, max);
  return cleaned.length ? cleaned : undefined;
};

function sanitizeConfig(raw: Record<string, unknown>, base: WorkspaceConfig): { next: WorkspaceConfig; sections: string[] } {
  const sections: string[] = [];
  const next: WorkspaceConfig = structuredClone(base);

  if (raw.design && typeof raw.design === "object") {
    const d = raw.design as Record<string, unknown>;
    if (typeof d.brandName === "string" && d.brandName.trim()) next.design.brandName = d.brandName.trim().slice(0, 40);
    if (typeof d.brandSubtitle === "string") next.design.brandSubtitle = d.brandSubtitle.trim().slice(0, 80);
    if (typeof d.theme === "string" && Object.hasOwn(themePalettes, d.theme)) next.design.theme = d.theme as ThemePreset;
    if (d.density === "compact" || d.density === "normal" || d.density === "comfortable") next.design.density = d.density as DensityMode;
    if (d.radius === "sharp" || d.radius === "normal" || d.radius === "rounded") next.design.radius = d.radius as RadiusMode;
    sections.push("ظاهر و دیزاین");
  }

  if (raw.modules && typeof raw.modules === "object") {
    const m = raw.modules as Record<string, unknown>;
    for (const k of Object.keys(defaultConfig.modules) as (keyof WorkspaceConfig["modules"])[]) {
      if (typeof m[k] === "boolean") next.modules[k] = m[k] as boolean;
    }
    sections.push("کنترل بخش‌ها");
  }

  if (raw.forms && typeof raw.forms === "object") {
    const f = raw.forms as Record<string, unknown>;
    const cs = cleanList(f.contactStages); if (cs) next.forms.contactStages = cs;
    const pr = cleanList(f.priorities); if (pr) next.forms.priorities = pr;
    const co = cleanList(f.callOutcomes); if (co) next.forms.callOutcomes = co;
    const ps = cleanList(f.projectStages); if (ps) next.forms.projectStages = ps;
    const pu = cleanList(f.projectUsages); if (pu) next.forms.projectUsages = pu;
    const qa = cleanList(f.quickActions); if (qa) next.forms.quickActions = qa;
    sections.push("گزینه‌های فرم");
  }

  if (raw.columns && typeof raw.columns === "object") {
    const c = raw.columns as Record<string, unknown>;
    if (Array.isArray(c.hidden)) next.columns.hidden = c.hidden.filter((v): v is string => typeof v === "string");
    if (Array.isArray(c.required)) next.columns.required = c.required.filter((v): v is string => typeof v === "string");
    if (Array.isArray(c.excelOrder)) next.columns.excelOrder = c.excelOrder.filter((v): v is string => typeof v === "string");
    if (c.labels && typeof c.labels === "object") {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(c.labels as Record<string, unknown>)) {
        if (typeof v === "string" && v.trim()) cleaned[k] = v.trim().slice(0, 60);
      }
      next.columns.labels = cleaned;
    }
    sections.push("ستون‌ها و جدول");
  }

  if (raw.excel && typeof raw.excel === "object") {
    const e = raw.excel as Record<string, unknown>;
    if (typeof e.trackingPrefix === "string" && e.trackingPrefix.trim()) next.excel.trackingPrefix = e.trackingPrefix.trim().replace(/\s+/g, "").slice(0, 16);
    if (e.defaultPolicy === "apply" || e.defaultPolicy === "fill") next.excel.defaultPolicy = e.defaultPolicy;
    if (typeof e.autoGenerateTracking === "boolean") next.excel.autoGenerateTracking = e.autoGenerateTracking;
    if (typeof e.allowCustomUuidOnCreate === "boolean") next.excel.allowCustomUuidOnCreate = e.allowCustomUuidOnCreate;
    if (Array.isArray(e.matchPriority)) {
      const valid = e.matchPriority.filter((k): k is "uuid" | "trackingCode" | "mobilePhone" => k === "uuid" || k === "trackingCode" || k === "mobilePhone");
      if (new Set(valid).size === 3) next.excel.matchPriority = valid;
    }
    sections.push("تنظیمات اکسل و UUID");
  }

  return { next: mergeConfig(next), sections };
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await getActor(req);
    assert(actor.rights.manage);
    const body = await readBody(req);
    const keys = boolKeys.filter((key) => typeof body[key] === "boolean");
    const hasConfig = body.config && typeof body.config === "object" && !Array.isArray(body.config);
    const resetConfig = body.resetConfig === true;
    assert(keys.length || hasConfig || resetConfig, "گزینه‌ای برای ذخیره انتخاب نشده است.", 400);

    const settings = await db.transaction(async (tx) => {
      await adminLock(tx);
      const [existing] = await tx.select().from(crmSettings).where(eq(crmSettings.id, "workspace"));
      const currentConfig = mergeConfig(existing?.config as Partial<WorkspaceConfig> | null);
      const patch: Partial<typeof crmSettings.$inferInsert> = {};
      const detailParts: string[] = [];

      for (const key of keys) {
        patch[key] = body[key] as boolean;
        detailParts.push(`${labels[key]}: ${body[key] ? "فعال" : "غیرفعال"}`);
      }

      if (resetConfig) {
        patch.config = defaultConfig as unknown as Record<string, unknown>;
        detailParts.push("بازنشانی پیکربندی به پیش‌فرض");
      } else if (hasConfig) {
        const { next, sections } = sanitizeConfig(body.config as Record<string, unknown>, currentConfig);
        patch.config = next as unknown as Record<string, unknown>;
        if (sections.length) detailParts.push(`بخش‌ها: ${sections.join("، ")}`);
      }

      const [row] = await tx.insert(crmSettings).values({ id: "workspace", ...patch }).onConflictDoUpdate({ target: crmSettings.id, set: patch }).returning();
      await logEvent(tx, actor, "settings.edit", "تنظیمات سامانه تغییر کرد", { detail: detailParts.join(" · "), meta: { keys, resetConfig } });
      return settingsOnly(row);
    });
    return Response.json({ settings, message: "تنظیمات ذخیره شد." });
  } catch (err) { return rejected(err); }
}
