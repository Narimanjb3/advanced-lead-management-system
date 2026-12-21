import { db } from "@/db";
import { followupLogs, leads, users } from "@/db/schema";
import { sql } from "drizzle-orm";
import { dateOffset, tehranDay } from "@/lib/jalali";
import { entityTypes, stages } from "@/types/crm";

export async function initializeDemo() {
  if (process.env.NODE_ENV === "production") throw new Error("Demo data cannot be initialized in production.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(4369201)`);
    if ((await tx.select({ id: users.id }).from(users).limit(1)).length) return;
    const team = await tx.insert(users).values([
      { name: "علیرضا رادمنش", email: "ceo@dotcrm.example", role: "ceo" },
      { name: "مریم کاظمی", email: "manager@dotcrm.example", role: "sales_manager" },
      { name: "علی نصیری", email: "ali@dotcrm.example", role: "sales_rep" },
      { name: "سارا محمدی", email: "sara@dotcrm.example", role: "sales_rep" },
    ]).returning();
    if ((await tx.select({ id: leads.id }).from(leads).limit(1)).length) return;
    const names = ["رامین آذری", "نگار ناصری", "پویا آزاد", "شیوا مهراد", "کاوه نیکزاد", "مینا رستمی", "اشکان روزبه", "رها کیانی", "سعید شریفی", "الناز شایان", "مهرداد ابراهیمی", "فریبا شهبازی"];
    const companies = ["آرمان سازه شمال", "راستا گستر", "سازه‌پرداز گیلان", "خط سوم بنا", "موج نوین انزلی", "آوید پیمان", "دنا طرح", "مدار سازه", "نیلگون شرق", "چوبین‌سازه", "نقش و پی", "بام و بنا"];
    const actions = ["پیگیری تأیید پیش‌فاکتور", "هماهنگی بازدید از پروژه", "ارسال نمونه متریال", "تماس برای نیازسنجی اولیه", "بررسی شرایط پرداخت"];
    const records = await tx.insert(leads).values(Array.from({ length: 42 }, (_, i) => {
      const status = i < 6 ? "won" : i < 9 ? "lost" : "active";
      const day = i < 9 || i % 10 === 0 ? null : dateOffset(i % 3 === 0 ? 0 : i % 5 - 1);
      return {
        fullName: names[i % names.length], companyName: i % 9 === 4 ? null : companies[i % companies.length], trackingCode: `LD-${2101 + i}`,
        position: ["پیمانکار", "مدیر پروژه", "سازنده"][i % 3], city: ["رشت", "لاهیجان", "انزلی"][i % 3], province: "گیلان",
        accountType: i % 9 === 4 ? entityTypes[0] : entityTypes[1],
        mobilePhone: `0900000${String(i + 1).padStart(4, "0")}`, leadSource: "داده نمونه",
        priority: ["بالا", "متوسط", "فوری", "پایین"][i % 4], contactStage: status === "won" ? stages[5] : status === "lost" ? stages[6] : stages[i % 5],
        assignedTo: i % 7 === 0 ? null : team[i % 3 + 1].id, status, nextAction: day ? actions[i % actions.length] : null,
        nextActionDate: day, updatedAt: new Date(Date.now() - (42-i)*60000),
      };
    })).returning();
    await tx.insert(followupLogs).values([2, 5, 3, 8, 5, 10, 8].flatMap((count, day) => Array.from({ length: count }, (_, i) => {
      const lead = records[(day * 6 + i) % records.length];
      return { leadId: lead.id, userId: lead.assignedTo || team[0].id, callOutcome: ["عدم پاسخ", "پاسخ داد و مذاکره شد", "هماهنگی جلسه"][i % 3], stageAtTime: lead.contactStage, notes: "گزارش نمونه تماس و بررسی نیاز پروژه.", nextAction: lead.nextAction, nextActionDate: lead.nextActionDate, createdAt: new Date(`${tehranDay(day - 6)}T08:${String(10 + i).padStart(2, "0")}:00Z`) };
    })));
  });
}
