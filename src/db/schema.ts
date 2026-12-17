import { pgTable, text, timestamp, uuid, integer, index, boolean, jsonb } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const trackingIdentity = sql<string>`upper(btrim(translate(tracking_code, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')))`;
const mobileDigits = sql<string>`regexp_replace(translate(mobile_phone, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g')`;
export const mobileIdentity = sql<string>`regexp_replace(${mobileDigits}, '^(0098|98|0)?(?=9[0-9]{9}$)', '0')`;

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  role: text("role").notNull().default("sales_rep"), // 'ceo' | 'sales_manager' | 'sales_rep'
  avatar: text("avatar"),
  status: text("status").default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // A: کد پیگیری
    trackingCode: text("tracking_code"),
    // B: نام و نام خانوادگی
    fullName: text("full_name").notNull(),
    // C: تلفن همراه
    mobilePhone: text("mobile_phone"),
    // D: سمت
    position: text("position"),
    // E: نام شرکت
    companyName: text("company_name"),
    // F: آدرس شرکت
    companyAddress: text("company_address"),
    // G: شماره ثابت
    landlinePhone: text("landline_phone"),
    // H: منبع ورودی
    leadSource: text("lead_source"),
    // I: استان
    province: text("province"),
    // J: شهر
    city: text("city"),
    // K: آدرس پروژه
    projectAddress: text("project_address"),
    // L: مرحله پروژه
    projectStage: text("project_stage"),
    // M: کاربری
    projectUsage: text("project_usage"),
    // N: تعداد طبقات
    floorsCount: text("floors_count"),
    // O: تعداد واحد
    unitsCount: text("units_count"),
    // P: متراژ
    areaSqm: text("area_sqm"),
    // Q: محصول مورد نیاز
    neededProduct: text("needed_product"),
    // R: شرایط پرداخت مورد نیاز
    paymentTerms: text("payment_terms"),
    // S: مرحله ارتباط
    contactStage: text("contact_stage"),
    // T: اولویت
    priority: text("priority"),
    // U: توضیحات
    description: text("description"),
    // V: اقدام بعدی
    nextAction: text("next_action"),
    // W: تاریخ اقدام بعدی
    nextActionDate: text("next_action_date"),
    // X: یادداشت ها
    notes: text("notes"),
    // Y: دلیل از دست رفتن مشتری
    lostReason: text("lost_reason"),
    // ستون کمکی: نوع شخصیت حقیقی یا حقوقی
    accountType: text("account_type"),
    // سیستم تخصیص و وضعیت
    assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
    status: text("status").default("active").notNull(), // 'active', 'won', 'lost', 'archived'
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_leads_tracking_code").on(table.trackingCode),
    index("idx_leads_mobile").on(table.mobilePhone),
    index("idx_leads_assigned").on(table.assignedTo),
    index("idx_leads_priority").on(table.priority),
    index("idx_leads_contact_stage").on(table.contactStage),
    index("idx_leads_account_type").on(table.accountType),
    index("idx_leads_next_action_date").on(table.nextActionDate),
    index("idx_leads_recent").on(table.updatedAt, table.id),
    index("idx_leads_tracking_identity").on(trackingIdentity),
    index("idx_leads_mobile_identity").on(mobileIdentity),
  ]
);

export const followupLogs = pgTable(
  "followup_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    callOutcome: text("call_outcome").notNull(), // 'پاسخ داد و مذاکره شد', 'عدم پاسخ', 'اشغال', 'ارسال پیامک', 'جلسه هماهنگ شد', ...
    stageAtTime: text("stage_at_time"),
    notes: text("notes"),
    nextAction: text("next_action"),
    nextActionDate: text("next_action_date"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_followups_lead_id").on(table.leadId),
    index("idx_followups_user_id").on(table.userId),
    index("idx_followups_created").on(table.createdAt),
  ]
);

export const importLogs = pgTable("import_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  filename: text("filename").notNull(),
  totalRows: integer("total_rows").default(0).notNull(),
  insertedCount: integer("inserted_count").default(0).notNull(),
  updatedCount: integer("updated_count").default(0).notNull(),
  errorCount: integer("error_count").default(0).notNull(),
  importedBy: uuid("imported_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Drizzle relations
export const usersRelations = relations(users, ({ many }) => ({
  assignedLeads: many(leads),
  followups: many(followupLogs),
}));

export const leadsRelations = relations(leads, ({ one, many }) => ({
  assignee: one(users, {
    fields: [leads.assignedTo],
    references: [users.id],
  }),
  followups: many(followupLogs),
}));

export const followupLogsRelations = relations(followupLogs, ({ one }) => ({
  lead: one(leads, {
    fields: [followupLogs.leadId],
    references: [leads.id],
  }),
  user: one(users, {
    fields: [followupLogs.userId],
    references: [users.id],
  }),
}));

export const crmSettings = pgTable("crm_settings", {
  id: text("id").primaryKey(),
  managerCanImport: boolean("manager_can_import").notNull().default(true),
  managerCanSync: boolean("manager_can_sync").notNull().default(true),
  managerCanExport: boolean("manager_can_export").notNull().default(true),
  managerCanArchive: boolean("manager_can_archive").notNull().default(false),
  requireFollowupDate: boolean("require_followup_date").notNull().default(false),
  config: jsonb("config").$type<Record<string, unknown>>(),
});

export const activity = pgTable("crm_activity", {
  id: uuid("id").defaultRandom().primaryKey(),
  kind: text("kind").notNull(),
  label: text("label").notNull(),
  detail: text("detail"),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
  meta: jsonb("meta").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [index("idx_activity_recent").on(table.createdAt, table.id), index("idx_activity_kind").on(table.kind)]);

export const leadComments = pgTable("lead_comments", {
  id: uuid("id").defaultRandom().primaryKey(),
  leadId: uuid("lead_id")
    .notNull()
    .references(() => leads.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  reportId: uuid("report_id"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [index("idx_comments_lead").on(table.leadId, table.createdAt), index("idx_comments_report").on(table.reportId)]);
