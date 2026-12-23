export const columns = [
  ["trackingCode", "کد پیگیری"], ["fullName", "نام و نام خانوادگی"], ["mobilePhone", "تلفن همراه"], ["position", "سمت"],
  ["companyName", "نام شرکت"], ["companyAddress", "آدرس شرکت"], ["landlinePhone", "شماره ثابت"], ["leadSource", "منبع ورودی"],
  ["province", "استان"], ["city", "شهر"], ["projectAddress", "آدرس پروژه"], ["projectStage", "مرحله پروژه"],
  ["projectUsage", "کاربری"], ["floorsCount", "تعداد طبقات"], ["unitsCount", "تعداد واحد"], ["areaSqm", "متراژ"],
  ["neededProduct", "محصول مورد نیاز"], ["paymentTerms", "شرایط پرداخت مورد نیاز"], ["contactStage", "مرحله ارتباط"], ["priority", "اولویت"],
  ["description", "توضیحات"], ["nextAction", "اقدام بعدی"], ["nextActionDate", "تاریخ اقدام بعدی"], ["notes", "یادداشت‌ها"], ["lostReason", "دلیل از دست رفتن مشتری"],
] as const;

export const entityField = ["accountType", "نوع شخصیت"] as const;
export const exportColumns = [...columns, entityField] as const;
export const entityTypes = ["حقیقی", "حقوقی"] as const;
export const idLabel = "شناسه پرونده";
export const allFieldLabels = new Map<string, string>([...exportColumns, [idLabel, idLabel] as const]);

export type Field = typeof columns[number][0];
export type Lead = Record<Exclude<Field, "fullName">, string | null> & { accountType: string | null; id: string; fullName: string; assignedTo: string | null; status: string; createdAt: string; updatedAt: string; assigneeName?: string | null; tags?: string[] | string | null; customFields?: Record<string, string> | null; lastActivityAt?: string | null };
export type BuiltInRole = "system_admin" | "general_manager" | "ceo" | "sales_manager" | "sales_rep";
export type Role = BuiltInRole | (string & {});
export type DataScope = "self" | "team" | "unit" | "all";
export type User = { id: string; name: string; email: string; phone: string | null; role: Role; status: string | null; avatar?: string | null; assignedCount?: number; loggedCount?: number; overdueCount?: number; teamId?: string | null; teamName?: string | null; managerId?: string | null; managerName?: string | null; roleScope?: DataScope | null; dataScope?: DataScope };
export type Report = { id: string; callOutcome: string; stageAtTime: string | null; notes: string | null; nextAction: string | null; nextActionDate: string | null; createdAt: string; userName: string | null };
export type Comment = { id: string; leadId: string; reportId: string | null; body: string; createdAt: string; userName: string | null; userRole: Role | null };

export type ThemePreset = "violet" | "indigo" | "emerald" | "amber" | "slate";
export type DensityMode = "compact" | "normal" | "comfortable";
export type RadiusMode = "sharp" | "normal" | "rounded";

export type DesignConfig = {
  brandName: string;
  brandSubtitle: string;
  theme: ThemePreset;
  density: DensityMode;
  radius: RadiusMode;
};

export type ModulesConfig = {
  welcomeBanner: boolean;
  metrics: boolean;
  trendChart: boolean;
  priorityQueue: boolean;
  recentLeads: boolean;
  dossierChat: boolean;
  reportComments: boolean;
  excelSheetView: boolean;
};

export type FormsConfig = {
  contactStages: string[];
  priorities: string[];
  callOutcomes: string[];
  projectStages: string[];
  projectUsages: string[];
  quickActions: string[];
};

export type ColumnsConfig = {
  hidden: string[];
  labels: Record<string, string>;
  required: string[];
  excelOrder: string[];
};

export type ExcelConfig = {
  trackingPrefix: string;
  defaultPolicy: "apply" | "fill";
  autoGenerateTracking: boolean;
  allowCustomUuidOnCreate: boolean;
  matchPriority: ("uuid" | "trackingCode" | "mobilePhone")[];
};

export type WorkspaceConfig = {
  design: DesignConfig;
  modules: ModulesConfig;
  forms: FormsConfig;
  columns: ColumnsConfig;
  excel: ExcelConfig;
};

export type Settings = {
  managerCanImport: boolean;
  managerCanSync: boolean;
  managerCanExport: boolean;
  managerCanArchive: boolean;
  requireFollowupDate: boolean;
  config: WorkspaceConfig;
};

export type Capabilities = { assign: boolean; create: boolean; archive: boolean; import: boolean; sync: boolean; export: boolean; reports: boolean; manage: boolean; users?: boolean; roles?: boolean; teams?: boolean; audit?: boolean; personal_reports?: boolean; activities?: boolean; followups?: boolean; sms?: boolean; sms_templates?: boolean; org_chart?: boolean; org_chart_manage?: boolean };
export type EventKind = "lead.create" | "lead.edit" | "lead.assign" | "lead.archive" | "lead.restore" | "lead.stage" | "lead.comment" | "report.create" | "excel.import" | "excel.sync" | "excel.export" | "team.create" | "team.edit" | "settings.edit";
export type Activity = { id: string; kind: EventKind; label: string; detail: string | null; actorName: string | null; leadId: string | null; createdAt: string; meta: Record<string, unknown> | null };
export type Summary = { total: number; today: number; overdue: number; upcoming: number; undated: number; unassigned: number; won: number; lost: number; archived: number; reports: number; todayDate: string };
export type Dashboard = { summary: Summary; stages: { stage: string | null; count: number }[]; series: { day: string; count: number }[]; queue: Lead[]; recent: Lead[] };
export type ListResult = { data: Lead[]; pagination: { page: number; limit: number; total: number; totalPages: number } };
export type IdSelection = { ids: string[]; total: number; truncated: boolean };
export type Session = { user: User; profiles: User[]; settings: Settings; rights: Capabilities };
export type ImportMode = "import" | "sync";
export type IssueCategory = "invalid" | "duplicate" | "conflict" | "archived" | "missing" | "empty";
export type ImportIssue = { row: number; reason: string; category: IssueCategory; field?: string };
export type ImportReason = { category: IssueCategory; label: string; count: number; hint: string };
export type ExcelPreview = { filename: string; sheet: string; total: number; unkeyed: number; headerRow: number; columns: { letter: string; header: string; label: string | null }[]; sample: { row: number; name: string; company: string; key: string }[] };
export type ImportResult = { total: number; inserted: number; updated: number; unchanged: number; skipped: number; errors: number; issues: ImportIssue[]; reasons: ImportReason[] };

export type UuidRegistryRow = {
  id: string;
  trackingCode: string | null;
  fullName: string;
  companyName: string | null;
  mobilePhone: string | null;
  accountType: string | null;
  status: string;
  updatedAt: string;
};

export type UuidOverview = {
  stats: {
    totalLeads: number;
    missingTracking: number;
    totalUsers: number;
    totalReports: number;
    totalComments: number;
    prefix: string;
  };
  data: UuidRegistryRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
};

export const roles: Record<string, string> = { system_admin: "مدیر سیستم", general_manager: "مدیر کل", ceo: "مدیرعامل", sales_manager: "مدیر فروش", sales_rep: "کارشناس فروش" };
export const roleLabel = (role?: string | null) => (role ? roles[role] ?? role : "—");
export const stages = ["تماس اولیه", "نیازسنجی شده", "صدور پیش‌فاکتور", "مذاکره و چانه‌زنی", "جلسه حضوری", "تایید نهایی و عقد قرارداد", "از دست رفته"];
export const priorities = ["فوری", "بالا", "متوسط", "پایین"];
export const outcomes = ["پاسخ داد و مذاکره شد", "عدم پاسخ", "خط اشغال بود", "ارسال پیام یا کاتالوگ", "جلسه هماهنگ شد", "پیش‌فاکتور ارسال شد", "عقد قرارداد", "عدم تمایل به همکاری"];
export const defaultProjectStages = ["گودبرداری و خاکبرداری", "فونداسیون", "اسکلت و سقف", "سفت کاری", "تاسیسات", "نازک کاری", "نما و محوطه سازی", "پایان کار"];
export const defaultProjectUsages = ["مسکونی", "مسکونی لوکس", "تجاری - اداری", "ویلایی", "صنعتی", "پزشکی و خدماتی", "مختلط"];
export const defaultQuickActions = ["تماس مجدد", "ارسال پیش‌فاکتور", "هماهنگی جلسه", "ارسال نمونه", "ارسال کاتالوگ"];

export const defaultConfig: WorkspaceConfig = {
  design: {
    brandName: "SAZA CRM",
    brandSubtitle: "مدیریت ارتباط با مشتریان",
    theme: "violet",
    density: "normal",
    radius: "normal",
  },
  modules: {
    welcomeBanner: true,
    metrics: true,
    trendChart: true,
    priorityQueue: true,
    recentLeads: true,
    dossierChat: true,
    reportComments: true,
    excelSheetView: true,
  },
  forms: {
    contactStages: [...stages],
    priorities: [...priorities],
    callOutcomes: [...outcomes],
    projectStages: [...defaultProjectStages],
    projectUsages: [...defaultProjectUsages],
    quickActions: [...defaultQuickActions],
  },
  columns: {
    hidden: [],
    labels: {},
    required: [],
    excelOrder: exportColumns.map(([key]) => key),
  },
  excel: {
    trackingPrefix: "LD-",
    defaultPolicy: "apply",
    autoGenerateTracking: true,
    allowCustomUuidOnCreate: false,
    matchPriority: ["uuid", "trackingCode", "mobilePhone"],
  },
};

export function mergeConfig(partial?: Partial<WorkspaceConfig> | null): WorkspaceConfig {
  const src = partial ?? {};
  const knownKeys = new Set<string>(exportColumns.map(([k]) => k));
  const rawOrder = Array.isArray(src.columns?.excelOrder) ? src.columns!.excelOrder.filter((k) => knownKeys.has(k)) : [];
  const fullOrder = [...new Set([...rawOrder, ...defaultConfig.columns.excelOrder])];
  return {
    design: { ...defaultConfig.design, ...(src.design ?? {}) },
    modules: { ...defaultConfig.modules, ...(src.modules ?? {}) },
    forms: {
      contactStages: src.forms?.contactStages?.length ? src.forms.contactStages : defaultConfig.forms.contactStages,
      priorities: src.forms?.priorities?.length ? src.forms.priorities : defaultConfig.forms.priorities,
      callOutcomes: src.forms?.callOutcomes?.length ? src.forms.callOutcomes : defaultConfig.forms.callOutcomes,
      projectStages: src.forms?.projectStages?.length ? src.forms.projectStages : defaultConfig.forms.projectStages,
      projectUsages: src.forms?.projectUsages?.length ? src.forms.projectUsages : defaultConfig.forms.projectUsages,
      quickActions: src.forms?.quickActions?.length ? src.forms.quickActions : defaultConfig.forms.quickActions,
    },
    columns: {
      hidden: Array.isArray(src.columns?.hidden) ? src.columns!.hidden.filter((k) => knownKeys.has(k)) : [],
      labels: src.columns?.labels && typeof src.columns.labels === "object" ? src.columns.labels : {},
      required: Array.isArray(src.columns?.required) ? src.columns!.required.filter((k) => knownKeys.has(k)) : [],
      excelOrder: fullOrder,
    },
    excel: {
      trackingPrefix: typeof src.excel?.trackingPrefix === "string" && src.excel.trackingPrefix.trim() ? src.excel.trackingPrefix.trim().slice(0, 16) : defaultConfig.excel.trackingPrefix,
      defaultPolicy: src.excel?.defaultPolicy === "fill" ? "fill" : "apply",
      autoGenerateTracking: typeof src.excel?.autoGenerateTracking === "boolean" ? src.excel.autoGenerateTracking : defaultConfig.excel.autoGenerateTracking,
      allowCustomUuidOnCreate: typeof src.excel?.allowCustomUuidOnCreate === "boolean" ? src.excel.allowCustomUuidOnCreate : defaultConfig.excel.allowCustomUuidOnCreate,
      matchPriority: Array.isArray(src.excel?.matchPriority) && src.excel!.matchPriority.length === 3 ? src.excel!.matchPriority : defaultConfig.excel.matchPriority,
    },
  };
}

export const defaultSettings: Settings = {
  managerCanImport: true,
  managerCanSync: true,
  managerCanExport: true,
  managerCanArchive: false,
  requireFollowupDate: false,
  config: defaultConfig,
};

export const themePalettes: Record<ThemePreset, { label: string; purple: string; dark: string; light: string; swatch: string; bannerFrom: string; bannerTo: string }> = {
  violet: { label: "بنفش رویال DOT", purple: "#7248e5", dark: "#6237d4", light: "#f0eafd", swatch: "#7248e5", bannerFrom: "#29194e", bannerTo: "#2d1a56" },
  indigo: { label: "آبی مهندسی", purple: "#3b5bdb", dark: "#2b46b5", light: "#eaf0ff", swatch: "#3b5bdb", bannerFrom: "#15254d", bannerTo: "#1c336b" },
  emerald: { label: "زمردی مدرن", purple: "#0d9488", dark: "#0f766e", light: "#e6f7f5", swatch: "#0d9488", bannerFrom: "#103534", bannerTo: "#134e4a" },
  amber: { label: "کهربایی پیمانکاری", purple: "#c26d12", dark: "#9a5209", light: "#fff2e2", swatch: "#c26d12", bannerFrom: "#3d230a", bannerTo: "#522f0d" },
  slate: { label: "سرمه‌ای مدیریتی", purple: "#334155", dark: "#1e293b", light: "#eef2f6", swatch: "#334155", bannerFrom: "#0f172a", bannerTo: "#1e293b" },
};

export const stageForOutcome: Record<string, string> = { "جلسه هماهنگ شد": stages[4], "پیش‌فاکتور ارسال شد": stages[2], "عقد قرارداد": stages[5], "عدم تمایل به همکاری": stages[6] };
export const closeStages = stages.slice(-2);
export const stageLabel = (stage: string | null | undefined) => ({ "تایید نهایی و عقد قرارداد": "عقد قرارداد", "مذاکره و چانه‌زنی": "در حال مذاکره", "نیازسنجی شده": "نیازسنجی", "صدور پیش‌فاکتور": "پیش‌فاکتور", "ارسال نمونه / پیش‌فاکتور": "ارسال نمونه" }[stage ?? ""] ?? stage) || "ثبت نشده";
export const roleRights = (role: Role, s: Settings): Capabilities => {
  const isSys = role === "ceo" || role === "system_admin";
  const isGm = role === "general_manager";
  const isMgr = role === "sales_manager";
  return {
    assign: isSys || isGm || isMgr, create: isSys || isGm || isMgr, archive: isSys || isGm || (isMgr && s.managerCanArchive),
    import: isSys || isGm || (isMgr && s.managerCanImport), sync: isSys || isGm || (isMgr && s.managerCanSync), export: isSys || isGm || (isMgr && s.managerCanExport),
    reports: isSys || isGm || isMgr, manage: isSys, users: isSys, roles: isSys, teams: isSys || isGm, audit: isSys || isGm,
    personal_reports: true, activities: true, followups: true,
  };
};
export const leadTitle = (lead: { fullName: string; companyName?: string | null }) => lead.fullName || lead.companyName || "پرونده بدون نام";
export const cleanName = (name?: string | null) => (name ?? "").replace(/^مهندس\s+/, "").replace(/\s*\([^)]*\)\s*$/, "");
export const entityLabel = (value?: string | null) => value === entityTypes[1] ? "حقوقی" : value === entityTypes[0] ? "حقیقی" : null;
export const fieldLabel = (key: string, config?: WorkspaceConfig | null) => config?.columns?.labels?.[key]?.trim() || allFieldLabels.get(key) || key;
