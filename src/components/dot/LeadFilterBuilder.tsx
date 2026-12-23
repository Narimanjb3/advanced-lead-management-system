"use client";

import { Plus, Trash2 } from "lucide-react";
import { cleanName, type User } from "@/types/crm";
import { Button } from "./ui";

export type AdvancedField = "fullName" | "companyName" | "trackingCode" | "mobilePhone" | "landlinePhone" | "city" | "province" | "leadSource" | "contactStage" | "priority" | "accountType" | "status" | "tags" | "neededProduct" | "projectAddress" | "assignedTo" | "createdAt" | "updatedAt" | "position" | "companyAddress" | "projectStage" | "projectUsage" | "floorsCount" | "unitsCount" | "areaSqm" | "paymentTerms" | "description" | "nextAction" | "nextActionDate" | "lastFollowupMethod" | "lastFollowupOutcome";
export type AdvancedOperator = "eq" | "neq" | "contains" | "starts" | "before" | "after" | "empty" | "not_empty";
export type FilterRule = { field: AdvancedField; operator: AdvancedOperator; value: string };
export type FilterGroup = { join: "and" | "or"; rules: FilterRule[] };
export type AdvancedFilter = { join: "and" | "or"; groups: FilterGroup[] };

const fields: { value: AdvancedField; label: string; kind?: "date" | "user" }[] = [
  { value: "fullName", label: "نام لید" }, { value: "companyName", label: "نام شرکت" },
  { value: "trackingCode", label: "کد پیگیری" }, { value: "mobilePhone", label: "تلفن همراه" },
  { value: "landlinePhone", label: "تلفن ثابت" }, { value: "city", label: "شهر" },
  { value: "province", label: "استان" }, { value: "leadSource", label: "منبع ورود" },
  { value: "contactStage", label: "مرحله ارتباط" }, { value: "priority", label: "اولویت" },
  { value: "accountType", label: "نوع شخصیت" }, { value: "status", label: "وضعیت پرونده" },
  { value: "tags", label: "برچسب‌ها" }, { value: "neededProduct", label: "محصول موردنیاز" },
  { value: "projectAddress", label: "نشانی پروژه" }, { value: "assignedTo", label: "مسئول پرونده", kind: "user" },
  { value: "createdAt", label: "تاریخ ایجاد", kind: "date" }, { value: "updatedAt", label: "آخرین ویرایش", kind: "date" },
  { value: "position", label: "سمت مخاطب" }, { value: "companyAddress", label: "نشانی شرکت" },
  { value: "projectStage", label: "مرحله پروژه" }, { value: "projectUsage", label: "کاربری پروژه" },
  { value: "floorsCount", label: "تعداد طبقات" }, { value: "unitsCount", label: "تعداد واحدها" },
  { value: "areaSqm", label: "مساحت (مترمربع)" }, { value: "paymentTerms", label: "شرایط پرداخت" },
  { value: "description", label: "شرح پرونده" }, { value: "nextAction", label: "اقدام بعدی" },
  { value: "nextActionDate", label: "موعد اقدام بعدی", kind: "date" },
  { value: "lastFollowupMethod", label: "روش آخرین پیگیری" }, { value: "lastFollowupOutcome", label: "نتیجه آخرین پیگیری" },
];
const operatorLabels: Record<AdvancedOperator, string> = { eq: "برابر با", neq: "برابر نباشد با", contains: "شامل باشد", starts: "شروع شود با", before: "قبل از", after: "بعد از", empty: "خالی باشد", not_empty: "خالی نباشد" };
const validOperators = (field: AdvancedField): AdvancedOperator[] => fields.find((item) => item.value === field)?.kind === "date" ? ["eq", "before", "after", "empty", "not_empty"] : ["eq", "neq", "contains", "starts", "empty", "not_empty"];
const emptyRule = (): FilterRule => ({ field: "fullName", operator: "contains", value: "" });

export function parseAdvancedFilter(value: string | null): AdvancedFilter {
  const fallback: AdvancedFilter = { join: "and", groups: [] };
  if (!value || value.length > 12000) return fallback;
  try {
    const raw = JSON.parse(value) as Partial<AdvancedFilter>;
    if ((raw.join !== "and" && raw.join !== "or") || !Array.isArray(raw.groups)) return fallback;
    const groups = raw.groups.slice(0, 8).flatMap((group) => {
      if (!group || (group.join !== "and" && group.join !== "or") || !Array.isArray(group.rules)) return [];
      const rules = group.rules.slice(0, 12).flatMap((rule) => {
        if (!rule || !fields.some((field) => field.value === rule.field)) return [];
        const field = rule.field as AdvancedField;
        const allowed = validOperators(field);
        // Invalid saved operators are discarded instead of silently changing the user's filter meaning.
        if (!allowed.includes(rule.operator as AdvancedOperator)) return [];
        const operator = rule.operator as AdvancedOperator;
        return [{ field, operator, value: typeof rule.value === "string" ? rule.value.slice(0, 200) : "" }];
      });
      return [{ join: group.join, rules }];
    });
    return { join: raw.join, groups };
  } catch { return fallback; }
}

export function readyAdvancedFilter(filter: AdvancedFilter): AdvancedFilter {
  const groups = filter.groups.map((group) => ({ ...group, rules: group.rules.filter((rule) => rule.operator === "empty" || rule.operator === "not_empty" || rule.value.trim() !== "") })).filter((group) => group.rules.length > 0);
  return { join: filter.join, groups };
}

export function LeadFilterBuilder({ value, users, onChange }: { value: AdvancedFilter; users: User[]; onChange: (next: AdvancedFilter) => void }) {
  const readyCount = readyAdvancedFilter(value).groups.reduce((sum, group) => sum + group.rules.length, 0);
  const rawCount = value.groups.reduce((sum, group) => sum + group.rules.length, 0);
  const canAddRule = (group: FilterGroup) => group.rules.length < 12 && rawCount < 40 && readyCount < 40;
  const updateGroup = (index: number, next: FilterGroup) => onChange({ ...value, groups: value.groups.map((group, i) => i === index ? next : group) });
  const updateRule = (groupIndex: number, ruleIndex: number, next: FilterRule) => {
    const group = value.groups[groupIndex];
    updateGroup(groupIndex, { ...group, rules: group.rules.map((rule, i) => i === ruleIndex ? next : rule) });
  };
  return <div className="lead-filter-builder" aria-label="فیلترهای ترکیبی پرونده">
    <div className="filter-builder-head">
      <div><strong>شرط‌های ترکیبی</strong><small>فیلتر در سرور اعمال می‌شود و محدوده دسترسی نقش حفظ می‌شود.</small></div>
      <label className="field filter-join">ترکیب گروه‌ها<select className="input" value={value.join} onChange={(event) => onChange({ ...value, join: event.target.value as "and" | "or" })}><option value="and">همه گروه‌ها (و)</option><option value="or">حداقل یک گروه (یا)</option></select></label>
    </div>
    {!value.groups.length && <p className="s4-muted">برای ساخت یک فیلتر چندشرطی، گروه اول را اضافه کنید.</p>}
    {value.groups.map((group, groupIndex) => <fieldset className="filter-group" key={groupIndex}>
      <legend>گروه {groupIndex + 1}</legend>
      <div className="filter-group-head"><label className="field filter-join">ترکیب شرط‌های این گروه<select className="input" value={group.join} onChange={(event) => updateGroup(groupIndex, { ...group, join: event.target.value as "and" | "or" })}><option value="and">همه شرط‌ها (و)</option><option value="or">حداقل یک شرط (یا)</option></select></label><Button size="small" kind="quiet" aria-label={`حذف گروه ${groupIndex + 1}`} onClick={() => onChange({ ...value, groups: value.groups.filter((_, i) => i !== groupIndex) })}><Trash2 size={14}/> حذف گروه</Button></div>
      {group.rules.map((rule, ruleIndex) => {
        const field = fields.find((item) => item.value === rule.field)!;
        const operators = validOperators(rule.field);
        return <div className="filter-rule" key={ruleIndex}>
          <label className="field">فیلد<select className="input" value={rule.field} onChange={(event) => { const nextField = event.target.value as AdvancedField; updateRule(groupIndex, ruleIndex, { field: nextField, operator: validOperators(nextField)[0], value: "" }); }}>{fields.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          <label className="field">شرط<select className="input" value={rule.operator} onChange={(event) => updateRule(groupIndex, ruleIndex, { ...rule, operator: event.target.value as AdvancedOperator })}>{operators.map((operator) => <option key={operator} value={operator}>{operatorLabels[operator]}</option>)}</select></label>
          {rule.operator !== "empty" && rule.operator !== "not_empty" && <label className="field">مقدار{field.kind === "date" ? <input className="input" type="date" value={rule.value} onChange={(event) => updateRule(groupIndex, ruleIndex, { ...rule, value: event.target.value })}/> : field.kind === "user" ? <select className="input" value={rule.value} onChange={(event) => updateRule(groupIndex, ruleIndex, { ...rule, value: event.target.value })}><option value="">انتخاب مسئول…</option><option value="unassigned">بدون مسئول</option>{users.filter((user) => user.status === "active").map((user) => <option key={user.id} value={user.id}>{cleanName(user.name)}</option>)}</select> : <input className="input" value={rule.value} maxLength={200} onChange={(event) => updateRule(groupIndex, ruleIndex, { ...rule, value: event.target.value })} placeholder="مقدار جستجو"/>}</label>}
          <Button size="small" kind="quiet" aria-label={`حذف شرط ${ruleIndex + 1}`} onClick={() => updateGroup(groupIndex, { ...group, rules: group.rules.filter((_, i) => i !== ruleIndex) })}><Trash2 size={14}/><span className="filter-remove-label">حذف شرط</span></Button>
        </div>;
      })}
      <Button size="small" kind="soft" disabled={!canAddRule(group)} onClick={() => updateGroup(groupIndex, { ...group, rules: [...group.rules, emptyRule()] })}><Plus size={14}/> افزودن شرط</Button>
    </fieldset>)}
    <div className="s4-row"><Button size="small" kind="soft" disabled={value.groups.length >= 8 || rawCount >= 40 || readyCount >= 40} onClick={() => onChange({ ...value, groups: [...value.groups, { join: "and", rules: [emptyRule()] }] })}><Plus size={14}/> افزودن گروه</Button>{value.groups.length > 0 && <Button size="small" kind="quiet" onClick={() => onChange({ join: "and", groups: [] })}>پاک‌کردن شرط‌های ترکیبی</Button>}</div>
    <small className="filter-builder-limit">حداکثر ۸ گروه و ۴۰ شرط؛ عبارت‌های ناقص تا زمان تکمیل در فهرست اعمال نمی‌شوند.</small>
  </div>;
}
