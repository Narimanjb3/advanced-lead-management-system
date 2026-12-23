"use client";

import { Archive, ArchiveRestore, ArrowLeft, CalendarClock, CalendarDays, CheckSquare, ChevronDown, CircleAlert, Clock3, Columns3, ContactRound, FileDown, List, MessageSquare, MousePointer2, Phone, PhoneCall, Plus, RefreshCw, Search, SlidersHorizontal, UserRound, UserRoundCheck, X, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { dialPhone, faNumber, formatJalaliDate, toPersianDigits } from "@/lib/jalali";
import { cleanName, entityLabel, entityTypes, exportColumns, fieldLabel, leadTitle, stageLabel, type Lead, type ListResult, type Session, type Summary, type User } from "@/types/crm";
import { DateBadge } from "./Dashboard";
import { Avatar, Badge, Button, Empty, Failure, Heading, IconButton, Loading, Modal, Pager, Stage, fileDownload, json, reason, request, useRemote, type OnToast } from "./ui";
import { SavedViews } from "./SavedViews";
import { FollowupWorkbench } from "./FollowupWorkbench";
import { SmsCampaignComposer, SmsComposer } from "./SmsCenter";
import { LeadFilterBuilder, parseAdvancedFilter, readyAdvancedFilter, type AdvancedFilter } from "./LeadFilterBuilder";

type Props = { mode: "leads" | "followups"; initial: URLSearchParams; revision: number; session: Session; team: User[]; summary?: Summary; openLead: (id: string) => void; logCall: (lead: Lead) => void; newLead: () => void; refresh: () => void; toast: OnToast };
const queues = [
  { value: "today", label: "پیگیری امروز", subtitle: "در صف اقدام امروز", icon: CalendarDays, tone: "violet", key: "today" },
  { value: "overdue", label: "پیگیری معوق", subtitle: "از موعد گذشته", icon: CircleAlert, tone: "orange", key: "overdue" },
  { value: "upcoming", label: "پیگیری آتی", subtitle: "برنامه روزهای بعد", icon: Clock3, tone: "blue", key: "upcoming" },
  { value: "none", label: "بدون موعد", subtitle: "نیاز به زمان‌بندی", icon: CalendarClock, tone: "teal", key: "undated" },
] as const;
const phone = (lead: Lead) => dialPhone(lead.mobilePhone) || dialPhone(lead.landlinePhone);

function MultiFilter({ label, icon, options, values, onChange, format }: { label: string; icon: ReactNode; options: { value: string; label: string }[]; values: string[]; onChange: (values: string[]) => void; format?: (value: string) => string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, [open]);
  const title = values.length ? values.map((value) => format?.(value) || options.find((option) => option.value === value)?.label || value).join("، ") : label;
  return <div className="multi-filter" ref={box}>
    <button type="button" className={`filter-trigger${values.length ? " filter-active" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="filter-label">{icon}</span><span className="filter-text">{values.length > 1 ? `${title} +${faNumber(values.length - 1)}` : title}</span><ChevronDown size={14} className="filter-chevron"/>
    </button>
    {open && <div className="filter-pop" role="group" aria-label={label}>
      <div className="filter-pop-head"><strong>{label}</strong>{values.length ? <button type="button" onClick={() => onChange([])}>پاک کردن</button> : null}</div>
      <div className="filter-options">{options.map((option) => <label key={option.value}><input type="checkbox" checked={values.includes(option.value)} onChange={() => onChange(values.includes(option.value) ? values.filter((v) => v !== option.value) : [...values, option.value])}/><span>{format?.(option.value) || option.label}</span></label>)}</div>
      <div className="filter-pop-foot"><Button size="small" kind="soft" onClick={() => { onChange(options.map((option) => option.value)); setOpen(false); }}>انتخاب همه</Button><Button size="small" onClick={() => { onChange([]); setOpen(false); }}>بازنشانی</Button></div>
    </div>}
  </div>;
}

export default function LeadWorkspace({ mode, initial, revision, session, team, summary, openLead, logCall, newLead, refresh, toast }: Props) {
  const followups = mode === "followups";
  const [search, setSearch] = useState(initial.get("search") || "");
  const [scope, setScope] = useState(initial.get("scope") || "all");
  const [queue, setQueue] = useState(initial.get("queue") || "all");
  const [stage, setStage] = useState<string[]>(initial.getAll("stage").flatMap((v) => v.split(",")).filter(Boolean));
  const [priority, setPriority] = useState<string[]>(initial.getAll("priority").flatMap((v) => v.split(",")).filter(Boolean));
  const [entity, setEntity] = useState<string[]>(initial.getAll("accountType").filter(Boolean));
  const [assigned, setAssigned] = useState<string[]>(initial.getAll("assignedTo").flatMap((v) => v.split(",")).filter(Boolean));
  const [compound, setCompound] = useState<AdvancedFilter>(() => parseAdvancedFilter(initial.get("filter")));
  const [advanced, setAdvanced] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(12);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [sweep, setSweep] = useState<number | null>(null);
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const [batch, setBatch] = useState<{ action: string; ids: string[]; filters?: string } | null>(null);
  const [smsLead, setSmsLead] = useState<Lead | null>(null);
  const [smsCampaignIds, setSmsCampaignIds] = useState<string[] | null>(null);

  const query = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(size) });
    if (scope !== "all" && !followups) params.set("scope", scope);
    if (followups) params.set("queue", queue);
    if (search.trim()) params.set("search", search.trim());
    for (const value of stage) params.append("stage", value);
    for (const value of priority) params.append("priority", value);
    for (const value of entity) params.append("accountType", value);
    for (const value of assigned) params.append("assignedTo", value);
    const ready = readyAdvancedFilter(compound);
    if (ready.groups.length) params.set("filter", JSON.stringify(ready));
    return params;
  }, [page, size, scope, queue, search, stage, priority, entity, assigned, compound, followups]);
  const key = `${revision}-${query.toString()}`;
  const selected = selection.key === key ? selection.ids : [];
  const response = useRemote<ListResult>(`/api/leads?${query}`, revision, search ? 200 : 0);
  const data = response.data;
  const rows = data?.data || [];
  const total = data?.pagination.total ?? 0;
  const archive = scope === "archive" && !followups;
  const canBulk = archive ? session.rights.archive : session.rights.assign || session.rights.archive || session.rights.sms;
  const selectable = !sheet && canBulk;
  const allSelected = !!rows.length && rows.every((row) => selected.includes(row.id));
  const someSelected = rows.some((row) => selected.includes(row.id));
  const activeFilters = stage.length + priority.length + entity.length + assigned.length + readyAdvancedFilter(compound).groups.reduce((sum, group) => sum + group.rules.length, 0);
  const filters = new URLSearchParams(query); filters.delete("page"); filters.delete("limit");

  const scopeFilters = filters.toString();
  const setSelected = (ids: string[]) => setSelection({ key, ids });
  const toggleRow = (index: number, additive?: boolean) => {
    const id = rows[index]?.id;
    if (!id) return;
    const base = additive ? selected : [];
    setSelected(base.includes(id) ? base.filter((item) => item !== id) : [...base, id]);
    setAnchor(index);
  };
  const rangeTo = (index: number, additive = true) => {
    const start = anchor ?? index;
    const [from, to] = start <= index ? [start, index] : [index, start];
    const slice = rows.slice(from, to + 1).map((row) => row.id);
    setSelected(additive ? [...new Set([...selected, ...slice])] : slice);
  };
  const rowPointer = (index: number, event: ReactPointerEvent) => {
    if (event.button !== 0 || !selectable) return;
    if (sweep === null) return;
    const start = Math.min(sweep, index), end = Math.max(sweep, index);
    const slice = rows.slice(start, end + 1).map((row) => row.id);
    setSelected([...new Set([...selected, ...slice])]);
  };
  const rowClick = (index: number, event: ReactMouseEvent, lead: Lead) => {
    if (!selectable) { openLead(lead.id); return; }
    if (event.shiftKey) { event.preventDefault(); rangeTo(index); return; }
    if (event.ctrlKey || event.metaKey) { event.preventDefault(); toggleRow(index, true); return; }
    openLead(lead.id);
  };
  const selectPage = (checked: boolean) => setSelected(checked ? rows.map((row) => row.id) : []);
  const selectFiltered = async () => {
    const res = await request<{ ids: string[]; total: number; truncated: boolean }>(`/api/leads?select=ids&${filters}`);
    setSelected(res.ids);
    if (res.truncated) toast(`اولین ${faNumber(res.ids.length)} نتیجه انتخاب شد. برای تغییر کل نتایج از گزینه «اعمال روی همه نتایج» استفاده کنید.`);
    else toast(`${faNumber(res.ids.length)} پرونده انتخاب شد.`);
  };
  const assignees = team.filter((member) => member.status === "active");
  const changeScope = (value: string) => { setScope(value); setPage(1); };
  const changeQueue = (value: string) => { setQueue(value); setPage(1); };
  const reset = () => { setSearch(""); setStage([]); setPriority([]); setEntity([]); setAssigned([]); setCompound({ join: "and", groups: [] }); setPage(1); };
  const multi = (values: string[], set: (next: string[]) => void) => { set(values); setPage(1); };
  const actions = (lead: Lead) => <div className="row-icons">
    {archive ? (session.rights.archive && <IconButton label="بازیابی پرونده" onClick={() => setBatch({ action: "restore", ids: [lead.id] })}><ArchiveRestore size={16}/></IconButton>) : <>
      {phone(lead) && <a className="icon-btn direct-call" title="تماس مستقیم" aria-label={`تماس مستقیم با ${leadTitle(lead)}`} href={`tel:${phone(lead)}`}><Phone size={15}/></a>}
      {lead.mobilePhone && session.rights.sms && <IconButton label="آماده‌سازی پیامک" onClick={() => setSmsLead(lead)}><MessageSquare size={16}/></IconButton>}
      <IconButton className="log-call" label="ثبت گزارش پیگیری" onClick={() => logCall(lead)}><PhoneCall size={16}/></IconButton>
      {session.rights.archive && !followups && <IconButton className="archive-icon" label="بایگانی پرونده" onClick={() => setBatch({ action: "archive", ids: [lead.id] })}><Archive size={16}/></IconButton>}
    </>}
    <IconButton label="مشاهده پرونده" onClick={() => openLead(lead.id)}><ArrowLeft size={16}/></IconButton>
  </div>;
  const config = session.settings.config;
  const stageList = config.forms.contactStages;
  const priorityList = config.forms.priorities;
  const hiddenSet = new Set(config.columns.hidden);
  const sheetCols = config.columns.excelOrder.filter((k) => !hiddenSet.has(k) && exportColumns.some(([ek]) => ek === k)) as (typeof exportColumns[number][0])[];
  const stageOptions = [...new Set([...stageList, "ارسال نمونه / پیش‌فاکتور", "__empty"])].map((value) => ({ value, label: value === "__empty" ? "ثبت نشده" : stageLabel(value) }));
  const navTabs = followups ? [["all", "همه پیگیری‌ها"], ...queues.map((item) => [item.value, item.label])] : [["all", "همه پرونده‌ها"], ...(session.rights.assign ? [["unassigned", "بدون مسئول"]] : []), ["won", "قراردادهای موفق"], ["lost", "از دست رفته"], ["archive", "بایگانی"]];
  return <div className="view-stack">
    <Heading title={followups ? "مرکز پیگیری" : "پرونده‌های لید"} subtitle={followups ? "اقدامات برنامه‌ریزی‌شده را پیدا کنید، تماس بگیرید و نتیجه را ثبت کنید." : "جستجو، فیلتر چندگانه، انتخاب گروهی و تکمیل اطلاعات پرونده‌ها."} actions={<>{!followups && session.rights.create && <Button kind="primary" onClick={newLead}><Plus size={18}/> پرونده جدید</Button>}</>}/>
    {followups && <FollowupWorkbench session={session} team={team} openLead={openLead} toast={toast}/>}
    {followups && <div className="metrics queue-metrics">{queues.map((item) => <button type="button" key={item.value} className={`panel metric${queue === item.value ? " metric-selected" : ""}`} onClick={() => changeQueue(queue === item.value ? "all" : item.value)} aria-pressed={queue === item.value}>
      <span className="metric-head"><span>{item.label}</span><span className={`metric-icon tone-${item.tone}`}><item.icon size={20}/></span></span><strong>{summary ? faNumber(summary[item.key]) : "—"}</strong><span className="metric-foot">{item.subtitle}</span></button>)}</div>}
    <section className="panel records-panel">
      <div className="tabs record-tabs" aria-label={followups ? "وضعیت زمان‌بندی" : "بازه پرونده‌ها"}>{navTabs.map(([value, label]) => <button type="button" key={value} onClick={() => followups ? changeQueue(value) : changeScope(value)} aria-pressed={(followups ? queue : scope) === value} className={(followups ? queue : scope) === value ? "tab-active" : ""}>{label}</button>)}</div>
      <div className="record-toolbar"><div className="record-search"><Search size={17}/><input type="search" aria-label="جستجو در پرونده‌ها" placeholder="جستجوی نام، شماره، شرکت، UUID یا کد..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}/>{search && <IconButton label="پاک کردن جستجو" onClick={() => { setSearch(""); setPage(1); }}><X size={15}/></IconButton>}</div>
        <div className="toolbar-actions"><Button aria-expanded={advanced} kind={activeFilters ? "soft" : "secondary"} onClick={() => setAdvanced(!advanced)}><SlidersHorizontal size={16}/> فیلترها{activeFilters ? <span className="filter-count">{faNumber(activeFilters)}</span> : null}</Button>
          {!followups && config.modules.excelSheetView && <Button aria-pressed={sheet} onClick={() => setSheet(!sheet)}>{sheet ? <List size={17}/> : <Columns3 size={17}/>} <span>{sheet ? "نمای فهرست" : "ستون‌های اکسل"}</span></Button>}
          <IconButton label="تازه‌سازی فهرست" onClick={response.reload}><RefreshCw size={16} className={response.loading ? "spin" : ""}/></IconButton>
        </div>
      </div>
      {advanced && <div className="advanced-filters">
        <MultiFilter label="مرحله ارتباط" icon={<Columns3 size={15}/>} options={stageOptions} values={stage} onChange={(values) => multi(values, setStage)} format={stageLabel}/>
        <MultiFilter label="اولویت" icon={<CircleAlert size={15}/>} options={priorityList.map((value) => ({ value, label: value }))} values={priority} onChange={(values) => multi(values, setPriority)}/>
        <MultiFilter label="نوع شخصیت" icon={<ContactRound size={15}/>} options={entityTypes.map((value) => ({ value, label: value }))} values={entity} onChange={(values) => multi(values, setEntity)}/>
        {session.rights.assign && <MultiFilter label="مسئول پیگیری" icon={<UserRound size={15}/>} options={[{ value: "unassigned", label: "بدون مسئول" }, ...assignees.map((u) => ({ value: u.id, label: cleanName(u.name) }))]} values={assigned} onChange={(values) => multi(values, setAssigned)}/>}
        {!followups && <LeadFilterBuilder value={compound} users={team} onChange={(next) => { setCompound(next); setPage(1); }}/>}
        <Button kind="quiet" onClick={reset}><X size={15}/> پاک کردن همه فیلترها</Button>
      </div>}
      {!followups && <SavedViews query={scopeFilters} session={session} toast={toast} onApply={(qs) => {
        const p = new URLSearchParams(qs);
        setSearch(p.get("search") || "");
        setScope(p.get("scope") || "all");
        setQueue(p.get("queue") || "all");
        setStage(p.getAll("stage").flatMap((v) => v.split(",")));
        setPriority(p.getAll("priority").flatMap((v) => v.split(",")));
        setEntity(p.getAll("accountType").flatMap((v) => v.split(",")));
        setAssigned(p.getAll("assignedTo").flatMap((v) => v.split(",")));
        setCompound(parseAdvancedFilter(p.get("filter")));
        setPage(1);
      }}/>}
      <div className="records-meta"><span>{total ? `${faNumber(total)} پرونده در این نما` : "بدون نتیجه"}{!followups && entity.length ? ` · ${entity.map((value) => entityLabel(value)).join("، ")}` : ""}</span>
        <div className="meta-side"><label>تعداد در صفحه <select aria-label="تعداد ردیف در صفحه" className="input compact-input" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>{[12, 25, 50, 100].map((n) => <option key={n} value={n}>{faNumber(n)}</option>)}</select></label></div>
      </div>
      {selectable && <div className="select-bar">
        <label className="select-all-cell"><input type="checkbox" aria-label="انتخاب همه ردیف‌های این صفحه" checked={allSelected} ref={(node) => { if (node) node.indeterminate = someSelected && !allSelected; }} onChange={(e) => selectPage(e.target.checked)}/> این صفحه</label>
        <div className="select-actions">
          <Button size="small" onClick={selectFiltered}><CheckSquare size={15}/> انتخاب همه نتایج فیلترشده</Button>
          {!!selected.length && <Button size="small" onClick={() => setSelected(rows.map((row) => row.id).filter((id) => !selected.includes(id)).concat(selected.filter((id) => !rows.some((row) => row.id === id))))}>معکوس کردن</Button>}
          <span className="select-hint" title="برای انتخاب بازه از شیفت و برای انتخاب تکی از کلید Ctrl استفاده کنید. کشیدن موس روی ردیف‌ها هم انتخاب را گسترش می‌دهد."><MousePointer2 size={14}/> شیفت = بازه · Ctrl = تکی · کشیدن موس = چندتایی</span>
        </div>
        {!!selected.length && <Button size="small" kind="quiet" onClick={() => setSelected([])}><X size={15}/> برداشتن انتخاب‌ها</Button>}
      </div>}
      {!!selected.length && <div className="bulk-bar"><strong>{faNumber(selected.length)} پرونده انتخاب شده</strong><div>
        {!archive && !followups && session.rights.sms && <Button size="small" kind="soft" disabled={selected.length > 1000} onClick={() => setSmsCampaignIds(selected)}><MessageSquare size={15}/> ساخت صف پیامک دستی</Button>}
        {!archive && session.rights.assign && <><Button size="small" kind="soft" onClick={() => setBatch({ action: "assign", ids: selected })}><UserRoundCheck size={15}/> تخصیص مسئول</Button><Button size="small" onClick={() => setBatch({ action: "stage", ids: selected })}>تغییر مرحله</Button><Button size="small" onClick={() => setBatch({ action: "priority", ids: selected })}>اولویت</Button><Button size="small" onClick={() => setBatch({ action: "entity", ids: selected })}>نوع شخصیت</Button></>}
        {!archive && !followups && session.rights.assign && <><Button size="small" onClick={() => setBatch({ action: "add_tag", ids: selected })}>افزودن برچسب</Button><Button size="small" onClick={() => setBatch({ action: "remove_tag", ids: selected })}>حذف برچسب</Button></>}
        {!archive && !followups && session.rights.activities && <Button size="small" onClick={() => setBatch({ action: "add_note", ids: selected })}>یادداشت گروهی</Button>}
        {session.rights.archive && <Button size="small" onClick={() => setBatch({ action: archive ? "restore" : "archive", ids: selected })}>{archive ? <ArchiveRestore size={15}/> : <Archive size={15}/>} {archive ? "بازیابی" : "بایگانی"}</Button>}
        {session.rights.export && <Button size="small" onClick={() => { void fileDownload(`/api/leads/export?ids=${encodeURIComponent(selected.join(","))}`, "selected-leads.csv").then(() => toast("خروجی CSV رکوردهای انتخاب‌شده آماده شد.")).catch((err) => toast(reason(err), "error")); }}><FileDown size={15}/> خروجی انتخاب‌ها (CSV)</Button>}
      </div></div>}
      {!!selected.length && selected.length > 1000 && session.rights.sms && !archive && !followups && <p className="s4-muted">برای ساخت صف پیامک دستی، حداکثر ۱٬۰۰۰ پرونده را در هر نوبت انتخاب کنید.</p>}
      {response.error ? <div className="panel-pad"><Failure message={response.error} retry={response.reload}/></div> : !data ? <Loading/> : !rows.length ? <Empty title="پرونده‌ای پیدا نشد" text={search || activeFilters ? "عبارت جستجو یا فیلترها را تغییر دهید." : "در این بخش هنوز پرونده‌ای وجود ندارد."} icon={<ContactRound size={25}/>} action={search || activeFilters ? <Button size="small" onClick={reset}>پاک کردن فیلترها</Button> : undefined}/> : sheet && config.modules.excelSheetView ? <div className="table-scroll xl-sheet"><table className="data-table"><thead><tr>{sheetCols.map((key) => <th key={key}>{fieldLabel(key, config)}</th>)}<th>شناسه یکتا (UUID)</th></tr></thead><tbody>{rows.map((lead) => <tr key={lead.id}>{sheetCols.map((key) => <td key={key} title={lead[key] ?? ""}>{key === "fullName" ? <button type="button" className="text-btn" onClick={() => openLead(lead.id)}>{leadTitle(lead)}</button> : key === "accountType" ? (entityLabel(lead.accountType) || "—") : key === "nextActionDate" ? (lead.nextActionDate ? formatJalaliDate(lead.nextActionDate) : "—") : lead[key] || "—"}</td>)}<td><code dir="ltr" style={{ fontSize: 10.5 }}>{lead.id}</code></td></tr>)}</tbody></table></div> : <>
        <div className="table-scroll desktop-records"><table className="data-table lead-table"><thead><tr>{selectable && <th className="checkbox-cell"><span className="sr-only">انتخاب</span></th>}<th>نام و شرکت</th>{!followups && <th className="contact-column">تلفن همراه</th>}<th>نوع</th><th>مرحله ارتباط</th><th>مسئول پیگیری</th><th>اقدام بعدی</th><th>عملیات</th></tr></thead><tbody>{rows.map((lead, index) => <tr key={lead.id} className={selected.includes(lead.id) ? "row-selected" : ""} onPointerDown={(event) => { if (selectable && (event.target as HTMLElement).closest(".row-icons") === null && (event.target as HTMLElement).tagName !== "INPUT") { setSweep(index); if (!event.shiftKey && !event.ctrlKey && !event.metaKey) setAnchor(index); } }} onPointerEnter={(event) => rowPointer(index, event)} onPointerUp={() => setSweep(null)}>
          {selectable && <td className="checkbox-cell"><input type="checkbox" readOnly aria-label={`انتخاب ${leadTitle(lead)}`} checked={selected.includes(lead.id)} onClick={(event) => { event.stopPropagation(); if (event.shiftKey) { event.preventDefault(); rangeTo(index); return; } if (event.ctrlKey || event.metaKey) { event.preventDefault(); toggleRow(index, true); return; } toggleRow(index); }}/></td>}
          <td><button type="button" className="name-cell" onClick={(event) => rowClick(index, event, lead)}><Avatar name={leadTitle(lead)} seed={index}/><span><strong>{leadTitle(lead)}</strong><small>{lead.companyName || lead.trackingCode || "بدون نام شرکت"}</small></span></button></td>
          {!followups && <td className="contact-column"><span dir="ltr" className="number-inline">{lead.mobilePhone ? toPersianDigits(lead.mobilePhone) : "—"}</span></td>}
          <td><Badge tone={lead.accountType === "حقوقی" ? "blue" : "teal"}>{entityLabel(lead.accountType) || "—"}</Badge></td>
          <td><Stage stage={lead.contactStage} status={lead.status}/></td><td>{cleanName(lead.assigneeName) || "بدون مسئول"}</td>
          <td><div className="due-cell"><DateBadge lead={lead} today={summary?.todayDate} relative/><small title={lead.nextAction || ""}>{lead.nextAction || (lead.nextActionDate ? formatJalaliDate(lead.nextActionDate) : "")}</small></div></td><td>{actions(lead)}</td>
        </tr>)}</tbody></table></div>
        <div className="mobile-records">{selectable && <label className="mobile-select-all"><input type="checkbox" checked={allSelected} onChange={(e) => selectPage(e.target.checked)}/> انتخاب همه در این صفحه</label>}{rows.map((lead, index) => <article className={`mobile-record${selected.includes(lead.id) ? " row-selected" : ""}`} key={lead.id}>
          <div><button type="button" className="name-cell" onClick={() => openLead(lead.id)}><Avatar name={leadTitle(lead)} seed={index}/><span><strong>{leadTitle(lead)}</strong><small>{lead.companyName || lead.trackingCode || "بدون نام شرکت"}</small></span></button>{selectable && <input type="checkbox" aria-label={`انتخاب ${leadTitle(lead)}`} checked={selected.includes(lead.id)} onChange={() => toggleRow(index, true)}/>}</div>
          <div className="mobile-record-info"><Badge tone={lead.accountType === "حقوقی" ? "blue" : "teal"}>{entityLabel(lead.accountType) || "—"}</Badge><Stage stage={lead.contactStage} status={lead.status}/><span><UserRound size={14}/> {cleanName(lead.assigneeName) || "بدون مسئول"}</span></div>
          <p>{lead.nextAction || "بدون اقدام ثبت‌شده"}</p><div><DateBadge lead={lead} today={summary?.todayDate} relative/>{actions(lead)}</div>
        </article>)}</div>
      </>}
      {data && <Pager {...data.pagination} onPage={setPage}/>}
    </section>
    {batch && <BatchModal key={`${batch.action}-${batch.ids.length}`} batch={batch} team={assignees} stageList={stageList} priorityList={priorityList} scope={scopeFilters} whole={total > selected.length} close={() => setBatch(null)} done={(message) => { setBatch(null); setSelected([]); toast(message); refresh(); }}/ >}
    {smsLead && <SmsComposer lead={smsLead} session={session} toast={toast} close={() => setSmsLead(null)}/>}
    {smsCampaignIds && <SmsCampaignComposer leadIds={smsCampaignIds} toast={toast} close={() => { setSmsCampaignIds(null); refresh(); }}/>}
  </div>;
}

function BatchModal({ batch: { action, ids }, team, stageList, priorityList, scope, whole, close, done }: { batch: { action: string; ids: string[] }; team: User[]; stageList: string[]; priorityList: string[]; scope: string; whole: boolean; close: () => void; done: (text: string) => void }) {
  const [value, setValue] = useState(action === "assign" ? "__choose" : "");
  const [note, setNote] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ total: number; succeeded: number; failed: number } | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const title = { assign: "تخصیص مسئول پیگیری", stage: "تغییر مرحله ارتباط", archive: "بایگانی پرونده", restore: "بازیابی پرونده", priority: "تغییر اولویت", entity: "تغییر نوع شخصیت", add_tag: "افزودن برچسب گروهی", remove_tag: "حذف برچسب گروهی", add_note: "ثبت یادداشت گروهی" }[action] || "عملیات گروهی";
  const previewOperation = async () => {
    setBusy(true); setError(""); setPreview(null); setRequestId(null);
    try {
      const result = await request<{ total: number; succeeded: number; failed: number }>("/api/leads/batch", json("POST", { action, ids, value: value.trim(), note: note.trim(), dryRun: true, filters: everywhere ? scope : undefined }));
      setPreview({ total: result.total, succeeded: result.succeeded, failed: result.failed });
    } catch (err) { setError(reason(err)); }
    finally { setBusy(false); }
  };
  const apply = async () => {
    if (!preview) return;
    setBusy(true); setError("");
    const operationKey = requestId ?? crypto.randomUUID();
    setRequestId(operationKey);
    try {
      const result = await request<{ message?: string; succeeded: number; failed: number }>("/api/leads/batch", json("POST", { requestId: operationKey, action, ids, value: value.trim(), note: note.trim(), filters: everywhere ? scope : undefined }));
      done(result.message ?? `عملیات گروهی: ${faNumber(result.succeeded)} موفق، ${faNumber(result.failed)} ناموفق.`);
    }
    catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  const setChoice = (next: string) => { setValue(next); setPreview(null); setRequestId(null); };
  const form = action === "assign" ? <label className="field">عضو تیم<select className="input" value={value} onChange={(e) => setChoice(e.target.value)}><option value="__choose" disabled>انتخاب مسئول...</option><option value="">برداشتن مسئولیت</option>{team.map((u) => <option key={u.id} value={u.id}>{cleanName(u.name)}</option>)}</select></label>
    : action === "stage" ? <label className="field">مرحله جدید<select className="input" value={value} onChange={(e) => setChoice(e.target.value)}><option value="">انتخاب مرحله...</option>{stageList.map((s) => <option key={s}>{s}</option>)}</select></label>
    : action === "priority" ? <label className="field">اولویت جدید<select className="input" value={value} onChange={(e) => setChoice(e.target.value)}><option value="">انتخاب اولویت...</option>{priorityList.map((p) => <option key={p}>{p}</option>)}</select></label>
    : action === "entity" ? <label className="field">نوع شخصیت<select className="input" value={value} onChange={(e) => setChoice(e.target.value)}><option value="">انتخاب...</option>{entityTypes.map((t) => <option key={t}>{t}</option>)}</select></label>
    : action === "add_tag" || action === "remove_tag" ? <label className="field">برچسب<input className="input" value={value} onChange={(e) => setChoice(e.target.value)} maxLength={80} required placeholder="مثلاً نیازمند پیگیری"/></label>
    : action === "add_note" ? <label className="field">متن یادداشت<textarea className="input" rows={4} value={note} onChange={(e) => { setNote(e.target.value); setPreview(null); setRequestId(null); }} maxLength={8000} required placeholder="یادداشت در تاریخچه هر پرونده ثبت می‌شود."/></label>
    : <p>{action === "archive" ? "پرونده از فهرست جاری خارج می‌شود. گزارش‌ها و شناسه آن حفظ می‌شوند و از تب بایگانی می‌توانید آن را بازگردانید." : "پرونده همراه با تاریخچه و مرحله قبلی به فهرست جاری برمی‌گردد."}</p>;
  const invalid = (action === "assign" && value === "__choose") || (["stage", "priority", "entity", "add_tag", "remove_tag"].includes(action) && !value.trim()) || (action === "add_note" && !note.trim());
  return <Modal title={title} subtitle={`${faNumber(ids.length)} پرونده انتخاب شده است`} icon={action === "archive" ? <Archive size={20}/> : <UserRoundCheck size={20}/>} onClose={close} busy={busy} footer={<><Button onClick={close} disabled={busy}>انصراف</Button><Button kind="soft" onClick={() => void previewOperation()} disabled={busy || invalid}>بررسی تغییرات</Button><Button kind={action === "archive" ? "danger" : "primary"} onClick={apply} disabled={busy || !preview}>{busy ? "در حال ثبت…" : "تأیید و ثبت"}</Button></>}>
    {error && <Failure message={error}/>}{form}
    {preview && <div className="s4-notice" role="status">بررسی بدون تغییر پرونده‌ها انجام شد: {faNumber(preview.total)} مورد، {faNumber(preview.succeeded)} قابل اجرا و {faNumber(preview.failed)} ناموفق. برای ثبت واقعی، تأیید نهایی را بزنید.</div>}
    {whole && <label className="toggle-row"><span><strong>اعمال روی همه نتایج این نما</strong><small>در حالت پیش‌فرض فقط {faNumber(ids.length)} پرونده انتخاب‌شده تغییر می‌کند.</small></span><input type="checkbox" role="switch" checked={everywhere} disabled={busy} onChange={(e) => { setEverywhere(e.target.checked); setPreview(null); setRequestId(null); }}/></label>}
  </Modal>;
}
