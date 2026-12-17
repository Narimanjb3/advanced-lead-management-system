"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Columns3,
  Copy,
  FileSpreadsheet,
  Fingerprint,
  KeyRound,
  LayoutGrid,
  ListChecks,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { faNumber } from "@/lib/jalali";
import {
  allFieldLabels,
  defaultConfig,
  exportColumns,
  themePalettes,
  type DensityMode,
  type FormsConfig,
  type ModulesConfig,
  type RadiusMode,
  type ThemePreset,
  type UuidOverview,
  type WorkspaceConfig,
} from "@/types/crm";
import { Badge, Button, Empty, Failure, Hint, IconButton, Loading, Pager, PanelHead, json, reason, request, useRemote, type OnToast } from "./ui";

type SaveConfigFn = (patch: Partial<WorkspaceConfig>, message?: string) => Promise<void>;

const moduleMeta: Record<keyof ModulesConfig, [string, string]> = {
  welcomeBanner: ["بنر خوش‌آمدگویی داشبورد", "کارت معرفی و دسترسی سریع بالای نمای کلی"],
  metrics: ["کارت‌های شاخص کلیدی (KPI)", "آمار کل پرونده‌ها، پیگیری امروز، معوق و موفق"],
  trendChart: ["نمودار روند پیگیری‌ها", "نمودار تعاملی تعداد گزارش‌های ۷ تا ۳۰ روز اخیر"],
  priorityQueue: ["فهرست پیگیری‌های در اولویت", "کارت نمایش فوری پرونده‌های نیازمند تماس در داشبورد"],
  recentLeads: ["جدول آخرین پرونده‌ها", "نمایش ۵ پرونده اخیر ثبت یا ویرایش‌شده در پایین داشبورد"],
  dossierChat: ["فضای گفتگوی تیم در پرونده", "تب چت داخلی بین مدیر و کارشناسان فروش روی هر پرونده"],
  reportComments: ["یادداشت روی گزارش‌های تماس", "امکان افزودن کامنت زیر هر گزارش پیگیری ثبت‌شده"],
  excelSheetView: ["نمای جدول ۲۵ ستونه اکسل", "دکمه جابجایی بین نمای فهرست ساده و جدول کامل ستون‌های اکسل"],
};

export function ModulesControl({ config, saving, onSave }: { config: WorkspaceConfig; saving: boolean; onSave: SaveConfigFn }) {
  const toggle = (key: keyof ModulesConfig) => {
    void onSave({ modules: { ...config.modules, [key]: !config.modules[key] } });
  };

  return (
    <section className="panel settings-panel">
      <PanelHead
        title="کنترل بخش‌ها و ماژول‌های برنامه"
        subtitle="هر بخش را فعال یا غیرفعال کنید تا برای تمام کاربران سازمان اعمال شود."
        icon={<LayoutGrid size={20} />}
      />
      <div className="settings-list config-grid-two">
        {(Object.keys(moduleMeta) as (keyof ModulesConfig)[]).map((key) => (
          <label key={key} className="toggle-row">
            <span>
              <strong>{moduleMeta[key][0]}</strong>
              <small>{moduleMeta[key][1]}</small>
            </span>
            <input type="checkbox" role="switch" checked={config.modules[key]} disabled={saving} onChange={() => toggle(key)} />
          </label>
        ))}
      </div>
    </section>
  );
}

const formGroups: { key: keyof FormsConfig; title: string; subtitle: string; placeholder: string }[] = [
  { key: "contactStages", title: "مراحل ارتباط (Pipeline)", subtitle: "گزینه‌های مرحله پرونده در فرم‌ها، فیلترها و تغییر گروهی", placeholder: "مثلاً: بررسی فنی کارگاه" },
  { key: "priorities", title: "سطوح اولویت", subtitle: "درجه‌بندی اهمیت پرونده‌ها برای صف پیگیری", placeholder: "مثلاً: ویژه" },
  { key: "callOutcomes", title: "نتایج تماس در ثبت گزارش", subtitle: "گزینه‌های مرحله اول ثبت گزارش پیگیری", placeholder: "مثلاً: درخواست نمونه مجدد" },
  { key: "projectStages", title: "مراحل ساخت پروژه", subtitle: "پیشنهادهای مرحله اجرایی پروژه ساختمانی", placeholder: "مثلاً: اجرای سقف" },
  { key: "projectUsages", title: "کاربری‌های پروژه", subtitle: "نوع کاربری پروژه ساختمانی در فرم پرونده", placeholder: "مثلاً: هتل آپارتمان" },
  { key: "quickActions", title: "اقدام‌های سریع پیگیری", subtitle: "دکمه‌های آماده مرحله دوم ثبت پیگیری", placeholder: "مثلاً: ارسال پیش‌فاکتور اصلاحی" },
];

export function FormsControl({ config, saving, onSave }: { config: WorkspaceConfig; saving: boolean; onSave: SaveConfigFn }) {
  const [forms, setForms] = useState<FormsConfig>(() => structuredClone(config.forms));
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);

  const addItem = (key: keyof FormsConfig) => {
    const val = (inputs[key] || "").trim();
    if (!val) return;
    if (forms[key].includes(val)) return;
    setForms((prev) => ({ ...prev, [key]: [...prev[key], val] }));
    setInputs((prev) => ({ ...prev, [key]: "" }));
    setDirty(true);
  };

  const removeItem = (key: keyof FormsConfig, item: string) => {
    if (forms[key].length <= 1) return;
    setForms((prev) => ({ ...prev, [key]: prev[key].filter((x) => x !== item) }));
    setDirty(true);
  };

  const moveItem = (key: keyof FormsConfig, index: number, delta: number) => {
    const list = [...forms[key]];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    setForms((prev) => ({ ...prev, [key]: list }));
    setDirty(true);
  };

  const commit = async () => {
    await onSave({ forms }, "گزینه‌های فرم‌ها و فیلترها ذخیره شد.");
    setDirty(false);
  };

  return (
    <div className="view-stack">
      <section className="panel">
        <PanelHead
          title="کنترل فرم‌ها و تغییر گزینه‌های انتخابی"
          subtitle="مقادیر لیست‌های کشویی پرونده و ثبت پیگیری را به‌صورت زنده ویرایش، اضافه یا مرتب کنید."
          icon={<ListChecks size={20} />}
          action={
            <div className="heading-actions">
              <Button size="small" onClick={() => { setForms(structuredClone(defaultConfig.forms)); setDirty(true); }} disabled={saving}>
                <RotateCcw size={15} /> پیش‌فرض
              </Button>
              <Button size="small" kind="primary" onClick={commit} disabled={saving || !dirty}>
                <Check size={15} /> ذخیره فرم‌ها
              </Button>
            </div>
          }
        />
        <div className="forms-editor-grid">
          {formGroups.map((group) => (
            <div className="form-editor-card" key={group.key}>
              <header>
                <strong>{group.title}</strong>
                <small>{group.subtitle}</small>
              </header>
              <div className="chip-editor-list">
                {forms[group.key].map((item, idx) => (
                  <div className="chip-editor-row" key={item}>
                    <span>{item}</span>
                    <div>
                      <IconButton label="بالا بردن" disabled={idx === 0} onClick={() => moveItem(group.key, idx, -1)}><ArrowUp size={13} /></IconButton>
                      <IconButton label="پایین بردن" disabled={idx === forms[group.key].length - 1} onClick={() => moveItem(group.key, idx, 1)}><ArrowDown size={13} /></IconButton>
                      <IconButton label={`حذف ${item}`} disabled={forms[group.key].length <= 1} onClick={() => removeItem(group.key, item)}><Trash2 size={13} /></IconButton>
                    </div>
                  </div>
                ))}
              </div>
              <form
                className="chip-add-form"
                onSubmit={(e) => { e.preventDefault(); addItem(group.key); }}
              >
                <input
                  className="input"
                  value={inputs[group.key] || ""}
                  placeholder={group.placeholder}
                  maxLength={80}
                  onChange={(e) => setInputs((prev) => ({ ...prev, [group.key]: e.target.value }))}
                />
                <Button size="small" kind="soft" type="submit"><Plus size={15} /> افزودن</Button>
              </form>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const matchLabels: Record<"uuid" | "trackingCode" | "mobilePhone", string> = {
  uuid: "شناسه یکتا (UUID)",
  trackingCode: "کد پیگیری (A)",
  mobilePhone: "شماره همراه (C)",
};

export function ColumnsExcelControl({ config, saving, onSave }: { config: WorkspaceConfig; saving: boolean; onSave: SaveConfigFn }) {
  const [cols, setCols] = useState(() => structuredClone(config.columns));
  const [excel, setExcel] = useState(() => structuredClone(config.excel));
  const [dirty, setDirty] = useState(false);

  const toggleHidden = (key: string) => {
    if (key === "fullName") return;
    setCols((prev) => ({
      ...prev,
      hidden: prev.hidden.includes(key) ? prev.hidden.filter((k) => k !== key) : [...prev.hidden, key],
    }));
    setDirty(true);
  };

  const toggleRequired = (key: string) => {
    setCols((prev) => ({
      ...prev,
      required: prev.required.includes(key) ? prev.required.filter((k) => k !== key) : [...prev.required, key],
    }));
    setDirty(true);
  };

  const setLabel = (key: string, value: string) => {
    setCols((prev) => ({ ...prev, labels: { ...prev.labels, [key]: value } }));
    setDirty(true);
  };

  const moveColumn = (index: number, delta: number) => {
    const order = [...cols.excelOrder];
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    setCols((prev) => ({ ...prev, excelOrder: order }));
    setDirty(true);
  };

  const moveMatch = (index: number, delta: number) => {
    const order = [...excel.matchPriority];
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    setExcel((prev) => ({ ...prev, matchPriority: order }));
    setDirty(true);
  };

  const commit = async () => {
    await onSave({ columns: cols, excel }, "تنظیمات ستون‌ها و فرآیندهای اکسل ذخیره شد.");
    setDirty(false);
  };

  const allKeys = cols.excelOrder.length ? cols.excelOrder : exportColumns.map(([k]) => k);

  return (
    <div className="view-stack">
      <section className="panel">
        <PanelHead
          title="تنظیمات فرآیند ورود، همگام‌سازی و خروجی اکسل"
          subtitle="کنترل پیشوند کد پیگیری، سیاست پیش‌فرض همگام‌سازی و اولویت تطبیق کلیدها"
          icon={<FileSpreadsheet size={20} />}
          action={
            <div className="heading-actions">
              <Button size="small" onClick={() => { setCols(structuredClone(defaultConfig.columns)); setExcel(structuredClone(defaultConfig.excel)); setDirty(true); }} disabled={saving}>
                <RotateCcw size={15} /> پیش‌فرض
              </Button>
              <Button size="small" kind="primary" onClick={commit} disabled={saving || !dirty}>
                <Check size={15} /> ذخیره تغییرات
              </Button>
            </div>
          }
        />
        <div className="data-content dialog-stack">
          <div className="field-grid">
            <label className="field">
              <span>پیشوند خودکار کد پیگیری</span>
              <input
                className="input"
                dir="ltr"
                maxLength={16}
                value={excel.trackingPrefix}
                onChange={(e) => { setExcel((p) => ({ ...p, trackingPrefix: e.target.value })); setDirty(true); }}
                placeholder="LD-"
              />
            </label>
            <label className="field">
              <span>رفتار پیش‌فرض به‌روزرسانی اکسل</span>
              <select
                className="input"
                value={excel.defaultPolicy}
                onChange={(e) => { setExcel((p) => ({ ...p, defaultPolicy: e.target.value === "fill" ? "fill" : "apply" })); setDirty(true); }}
              >
                <option value="apply">اعمال مقادیر جدید روی پرونده (Apply)</option>
                <option value="fill">فقط تکمیل فیلدهای خالی (Fill Missing Only)</option>
              </select>
            </label>
          </div>
          <div className="config-grid-two">
            <label className="toggle-row">
              <span>
                <strong>تولید خودکار کد پیگیری</strong>
                <small>برای پرونده‌های جدید بدون کد پیگیری، کد اختصاصی ساخته شود.</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={excel.autoGenerateTracking}
                onChange={(e) => { setExcel((p) => ({ ...p, autoGenerateTracking: e.target.checked })); setDirty(true); }}
              />
            </label>
            <label className="toggle-row">
              <span>
                <strong>امکان ثبت UUID دستی هنگام ایجاد پرونده</strong>
                <small>نمایش فیلد UUID اختصاصی در فرم ثبت پرونده برای مهاجرت یا اتصال به سیستم‌های دیگر</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={excel.allowCustomUuidOnCreate}
                onChange={(e) => { setExcel((p) => ({ ...p, allowCustomUuidOnCreate: e.target.checked })); setDirty(true); }}
              />
            </label>
          </div>
          <div className="match-order-box">
            <strong>اولویت تطبیق ردیف‌ها در همگام‌سازی اکسل:</strong>
            <div className="match-order-list">
              {excel.matchPriority.map((key, idx) => (
                <div className="match-pill" key={key}>
                  <span>{faNumber(idx + 1)}. {matchLabels[key]}</span>
                  <div>
                    <IconButton label="اولویت بالاتر" disabled={idx === 0} onClick={() => moveMatch(idx, -1)}><ArrowUp size={13} /></IconButton>
                    <IconButton label="اولویت پایین‌تر" disabled={idx === excel.matchPriority.length - 1} onClick={() => moveMatch(idx, 1)}><ArrowDown size={13} /></IconButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <PanelHead
          title="کنترل اختصاصی ستون‌های جدول و اکسل (۲۵ ستون + نوع شخصیت)"
          subtitle="نام نمایشی، نمایش/مخفی‌سازی، اجباری بودن در فرم و ترتیب ستون‌ها در خروجی اکسل را کنترل کنید."
          icon={<Columns3 size={20} />}
          action={<Badge tone="violet">{faNumber(allKeys.length - cols.hidden.length)} ستون فعال</Badge>}
        />
        <div className="table-scroll">
          <table className="data-table columns-control-table">
            <thead>
              <tr>
                <th>ترتیب</th>
                <th>نام پیش‌فرض</th>
                <th>نام سفارشی نمایشی</th>
                <th>نمایش در جدول/خروجی</th>
                <th>الزامی در فرم</th>
              </tr>
            </thead>
            <tbody>
              {allKeys.map((key, idx) => {
                const defaultTitle = allFieldLabels.get(key) || key;
                const isHidden = cols.hidden.includes(key);
                const isReq = cols.required.includes(key);
                return (
                  <tr key={key}>
                    <td>
                      <div className="row-icons">
                        <Badge tone="slate">{faNumber(idx + 1)}</Badge>
                        <IconButton label="انتقال به بالا" disabled={idx === 0} onClick={() => moveColumn(idx, -1)}><ArrowUp size={14} /></IconButton>
                        <IconButton label="انتقال به پایین" disabled={idx === allKeys.length - 1} onClick={() => moveColumn(idx, 1)}><ArrowDown size={14} /></IconButton>
                      </div>
                    </td>
                    <td><strong>{defaultTitle}</strong><small dir="ltr" className="muted" style={{ display: "block", fontSize: 10 }}>{key}</small></td>
                    <td>
                      <input
                        className="input compact-text-input"
                        value={cols.labels[key] ?? ""}
                        placeholder={defaultTitle}
                        maxLength={60}
                        onChange={(e) => setLabel(key, e.target.value)}
                      />
                    </td>
                    <td>
                      <label className="inline-check">
                        <input type="checkbox" checked={!isHidden} disabled={key === "fullName"} onChange={() => toggleHidden(key)} />
                        <span>{isHidden ? "مخفی" : "فعال"}</span>
                      </label>
                    </td>
                    <td>
                      <label className="inline-check">
                        <input type="checkbox" checked={isReq} onChange={() => toggleRequired(key)} />
                        <span>{isReq ? "الزامی" : "اختیاری"}</span>
                      </label>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function DesignControl({ config, saving, onSave, onResetAll }: { config: WorkspaceConfig; saving: boolean; onSave: SaveConfigFn; onResetAll: () => Promise<void> }) {
  const [design, setDesign] = useState(() => structuredClone(config.design));
  const [dirty, setDirty] = useState(false);

  const commit = async () => {
    await onSave({ design }, "تنظیمات دیزاین و هویت بصری ذخیره شد.");
    setDirty(false);
  };

  return (
    <section className="panel">
      <PanelHead
        title="کنترل دیزاین، تم رنگی و هویت بصری برنامه"
        subtitle="رنگ سازمانی، نام برند، تراکم صفحه و انحنای کارت‌ها را به‌صورت زنده تغییر دهید."
        icon={<Palette size={20} />}
        action={
          <div className="heading-actions">
            <Button size="small" onClick={onResetAll} disabled={saving}><RotateCcw size={15} /> بازنشانی کل تنظیمات</Button>
            <Button size="small" kind="primary" onClick={commit} disabled={saving || !dirty}><Check size={15} /> ذخیره دیزاین</Button>
          </div>
        }
      />
      <div className="data-content dialog-stack">
        <div className="field-grid">
          <label className="field">
            <span>نام سامانه (برند)</span>
            <input className="input" dir="auto" maxLength={40} value={design.brandName} onChange={(e) => { setDesign((d) => ({ ...d, brandName: e.target.value })); setDirty(true); }} />
          </label>
          <label className="field">
            <span>زیرعنوان کنار لوگو</span>
            <input className="input" maxLength={80} value={design.brandSubtitle} onChange={(e) => { setDesign((d) => ({ ...d, brandSubtitle: e.target.value })); setDirty(true); }} />
          </label>
        </div>

        <fieldset className="sync-policy" style={{ border: 0, padding: 0 }}>
          <legend style={{ fontSize: 12, fontWeight: 730, color: "#574669", marginBottom: 8 }}>پالت رنگی اصلی برنامه</legend>
          <div className="theme-swatches">
            {(Object.keys(themePalettes) as ThemePreset[]).map((key) => {
              const p = themePalettes[key];
              const active = design.theme === key;
              return (
                <button
                  type="button"
                  key={key}
                  className={`theme-card${active ? " is-active" : ""}`}
                  onClick={() => { setDesign((d) => ({ ...d, theme: key })); setDirty(true); }}
                >
                  <span className="theme-dot" style={{ background: `linear-gradient(135deg, ${p.swatch}, ${p.dark})` }} />
                  <strong>{p.label}</strong>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="field-grid">
          <label className="field">
            <span>تراکم رابط کاربری (Density)</span>
            <select className="input" value={design.density} onChange={(e) => { setDesign((d) => ({ ...d, density: e.target.value as DensityMode })); setDirty(true); }}>
              <option value="compact">فشرده (نمایش ردیف‌های بیشتر)</option>
              <option value="normal">متعادل (پیشنهادی)</option>
              <option value="comfortable">راحت (فاصله‌گذاری بازتر)</option>
            </select>
          </label>
          <label className="field">
            <span>انحنای کارت‌ها و دکمه‌ها</span>
            <select className="input" value={design.radius} onChange={(e) => { setDesign((d) => ({ ...d, radius: e.target.value as RadiusMode })); setDirty(true); }}>
              <option value="sharp">مهندسی و تیز (۶px)</option>
              <option value="normal">استاندارد مدرن (۱۴px)</option>
              <option value="rounded">کاملاً نرم و گرد (۲۰px)</option>
            </select>
          </label>
        </div>
        <Hint>پس از ذخیره، تم رنگی و مشخصات برند بلافاصله در تمام صفحات دسکتاپ، تبلت و موبایل اعمال می‌شود.</Hint>
      </div>
    </section>
  );
}

export function UuidControl({ revision, refresh, toast, openLead }: { revision: number; refresh: () => void; toast: OnToast; openLead: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [page, setPage] = useState(1);
  const [probe, setProbe] = useState("");
  const [probeResult, setProbeResult] = useState<{ valid: boolean; exists?: boolean; leadId?: string; message: string } | null>(null);
  const [generated, setGenerated] = useState<{ uuid: string; trackingCode: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [editingCode, setEditingCode] = useState<{ id: string; code: string } | null>(null);

  const query = new URLSearchParams({ page: String(page), limit: "10" });
  if (search.trim()) query.set("search", search.trim());
  if (onlyMissing) query.set("missing", "true");
  const overview = useRemote<UuidOverview>(`/api/uuids?${query}`, revision, search ? 200 : 0);

  const validateUuid = async () => {
    if (!probe.trim()) return;
    setBusy(true);
    try {
      const res = await request<{ valid: boolean; exists?: boolean; leadId?: string; message: string }>("/api/uuids", json("POST", { action: "validate", uuid: probe.trim() }));
      setProbeResult(res);
    } catch (err) { toast(reason(err), "error"); } finally { setBusy(false); }
  };

  const generateBatch = async () => {
    setBusy(true);
    try {
      const res = await request<{ items: { uuid: string; trackingCode: string }[] }>("/api/uuids", json("POST", { action: "generate", count: 5 }));
      setGenerated(res.items);
      toast("۵ شناسه UUID v4 جدید تولید شد.");
    } catch (err) { toast(reason(err), "error"); } finally { setBusy(false); }
  };

  const backfill = async () => {
    setBusy(true);
    try {
      const res = await request<{ message: string }>("/api/uuids", json("POST", { action: "backfill_tracking" }));
      toast(res.message);
      refresh();
      overview.reload();
    } catch (err) { toast(reason(err), "error"); } finally { setBusy(false); }
  };

  const saveCode = async () => {
    if (!editingCode || !editingCode.code.trim()) return;
    setBusy(true);
    try {
      const res = await request<{ message: string }>("/api/uuids", json("POST", { action: "reassign_tracking", leadId: editingCode.id, trackingCode: editingCode.code.trim() }));
      toast(res.message);
      setEditingCode(null);
      refresh();
      overview.reload();
    } catch (err) { toast(reason(err), "error"); } finally { setBusy(false); }
  };

  const copyText = async (text: string, label = "کپی شد.") => {
    try { await navigator.clipboard.writeText(text); toast(label); } catch { toast("کپی انجام نشد.", "error"); }
  };

  const stats = overview.data?.stats;

  return (
    <div className="view-stack">
      <div className="metrics">
        <div className="panel metric">
          <span className="metric-head"><span>UUID پرونده‌ها</span><span className="metric-icon tone-violet"><Fingerprint size={19} /></span></span>
          <strong>{stats ? faNumber(stats.totalLeads) : "—"}</strong>
          <span className="metric-foot">۱۰۰٪ دارای UUID v4 یکتا</span>
        </div>
        <div className="panel metric">
          <span className="metric-head"><span>بدون کد پیگیری</span><span className="metric-icon tone-orange"><KeyRound size={19} /></span></span>
          <strong>{stats ? faNumber(stats.missingTracking) : "—"}</strong>
          <span className="metric-foot">پیشوند فعلی: <bdi dir="ltr">{stats?.prefix || "LD-"}</bdi></span>
        </div>
        <div className="panel metric">
          <span className="metric-head"><span>UUID گزارش‌ها</span><span className="metric-icon tone-blue"><Sparkles size={19} /></span></span>
          <strong>{stats ? faNumber(stats.totalReports) : "—"}</strong>
          <span className="metric-foot">متصل با کلید خارجی به پرونده</span>
        </div>
        <div className="panel metric">
          <span className="metric-head"><span>UUID پیام‌ها و اعضا</span><span className="metric-icon tone-teal"><KeyRound size={19} /></span></span>
          <strong>{stats ? faNumber(stats.totalComments + stats.totalUsers) : "—"}</strong>
          <span className="metric-foot">{stats ? `${faNumber(stats.totalUsers)} عضو · ${faNumber(stats.totalComments)} پیام` : ""}</span>
        </div>
      </div>

      <div className="work-grid">
        <section className="panel">
          <PanelHead title="اعتبارسنجی و رهگیری UUID" subtitle="هر شناسه ۳۶ کاراکتری را بررسی کنید تا موجودیت متصل به آن پیدا شود." icon={<Search size={19} />} />
          <div className="data-content dialog-stack">
            <div className="chip-add-form">
              <input
                className="input"
                dir="ltr"
                value={probe}
                onChange={(e) => setProbe(e.target.value)}
                placeholder="xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx"
              />
              <Button kind="primary" size="small" onClick={validateUuid} disabled={busy || !probe.trim()}>بررسی</Button>
            </div>
            {probeResult && (
              <div className={`message ${probeResult.valid ? "message-hint" : "message-error"}`}>
                <span>{probeResult.message}</span>
                {probeResult.leadId && (
                  <Button size="small" kind="soft" onClick={() => openLead(probeResult.leadId!)}>باز کردن پرونده <ArrowLeft size={14} /></Button>
                )}
              </div>
            )}
          </div>
        </section>

        <section className="panel">
          <PanelHead
            title="تولید UUID اختصاصی و تکمیل کدها"
            subtitle="ساخت UUID v4 استاندارد برای فایل اکسل یا اتصال سیستم‌های جانبی"
            icon={<Fingerprint size={19} />}
            action={
              <div className="heading-actions">
                <Button size="small" onClick={backfill} disabled={busy || !stats?.missingTracking}>تکمیل کدهای خالی</Button>
                <Button size="small" kind="soft" onClick={generateBatch} disabled={busy}><Plus size={15} /> تولید ۵ شناسه</Button>
              </div>
            }
          />
          <div className="data-content dialog-stack">
            {generated.length ? (
              <div className="uuid-gen-list">
                {generated.map((item) => (
                  <div className="uuid-gen-row" key={item.uuid}>
                    <code dir="ltr">{item.uuid}</code>
                    <Badge tone="slate"><bdi dir="ltr">{item.trackingCode}</bdi></Badge>
                    <IconButton label="کپی UUID" onClick={() => copyText(item.uuid, "UUID کپی شد.")}><Copy size={14} /></IconButton>
                  </div>
                ))}
              </div>
            ) : (
              <Hint>برای آماده‌سازی فایل‌های اکسل جدید یا اتصال به API، می‌توانید شناسه UUID v4 و کد پیگیری استاندارد تولید کنید.</Hint>
            )}
          </div>
        </section>
      </div>

      <section className="panel">
        <PanelHead
          title="دفتر ثبت شناسه‌های پرونده (UUID Registry)"
          subtitle="مشاهده، جستجو، کپی UUID و اصلاح کد پیگیری هر پرونده"
          icon={<KeyRound size={19} />}
          action={
            <div className="heading-actions">
              <label className="inline-check">
                <input type="checkbox" checked={onlyMissing} onChange={(e) => { setOnlyMissing(e.target.checked); setPage(1); }} />
                <span>فقط بدون کد پیگیری</span>
              </label>
              <IconButton label="تازه‌سازی" onClick={overview.reload}><RefreshCw size={16} className={overview.loading ? "spin" : ""} /></IconButton>
            </div>
          }
        />
        <div className="record-toolbar">
          <div className="record-search">
            <Search size={16} />
            <input type="search" placeholder="جستجو با UUID، کد پیگیری، نام یا شماره..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </div>
        </div>
        {overview.error ? <div className="panel-pad"><Failure message={overview.error} retry={overview.reload} /></div> : !overview.data ? <Loading /> : !overview.data.data.length ? <Empty title="شناسه‌ای یافت نشد" /> : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>پرونده</th>
                  <th>کد پیگیری</th>
                  <th>شناسه یکتای UUID</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {overview.data.data.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <button type="button" className="text-btn" onClick={() => openLead(row.id)}>
                        {row.fullName || row.companyName || "بدون نام"}
                      </button>
                    </td>
                    <td>
                      {editingCode?.id === row.id ? (
                        <div className="row-icons">
                          <input className="input compact-text-input" dir="ltr" value={editingCode.code} onChange={(e) => setEditingCode({ id: row.id, code: e.target.value })} />
                          <Button size="small" kind="primary" onClick={saveCode} disabled={busy}>ثبت</Button>
                          <Button size="small" onClick={() => setEditingCode(null)}>لغو</Button>
                        </div>
                      ) : (
                        <button type="button" className="text-btn" onClick={() => setEditingCode({ id: row.id, code: row.trackingCode || "" })}>
                          <bdi dir="ltr">{row.trackingCode || "تعیین کد..."}</bdi>
                        </button>
                      )}
                    </td>
                    <td>
                      <div className="row-icons">
                        <code dir="ltr" style={{ fontSize: 11 }}>{row.id}</code>
                        <IconButton label="کپی UUID" onClick={() => copyText(row.id, "UUID کپی شد.")}><Copy size={14} /></IconButton>
                      </div>
                    </td>
                    <td>
                      <IconButton label="مشاهده پرونده" onClick={() => openLead(row.id)}><ArrowLeft size={15} /></IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {overview.data && <Pager {...overview.data.pagination} onPage={setPage} />}
      </section>
    </div>
  );
}
