"use client";
/**
 * Host adapter for the Communications module (maps SAZA CRM's real API client to the module's typed props).
 * Reference: main @ 4b1f10061bb3571853527a8e692003d48c616216 (v0.1.0-alpha.16).
 *
 * Every endpoint below was read from that commit:
 *  - SMS (PHP backend only; src/app/api has no sms route):  php-backend/src/sms.php
 *  - Leads list / detail / follow-up (both backends):        php-backend/src/read.php, crm.php; src/app/api/leads/*
 *  - Activity log (reports right):                           php-backend/src/management.php (GET /api/activity)
 * Authorization is enforced by the server. The capabilities below only decide what the UI offers.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { json, request, RequestError, reason, useRemote, type OnToast } from "@/components/dot/ui";
import { displayDate, normalizeDay } from "@/lib/jalali";
import type { ListResult, Session } from "@/types/crm";
import { CommunicationsFeature } from "./CommunicationsFeature";
import { failed, makeRequestId, ok, uncertain } from "./communications.logic";
import type {
  CallResultInput, CommLead, CommunicationEvent, CommunicationEventKind, CommunicationsActions, CommunicationsCapabilities,
  CommunicationsView, ConsentMap, ConsentSource, EventVerification, HostResult, QueueStatus, Resource, SmsQueue, SmsTemplate,
  CommunicationsSession, QueueRecipient, RecipientDraft, RecipientStatus, SkipReason,
} from "./communications.types";
import "./communications-feature.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";
const LEAD_LIMIT = 100; // php-backend/src/read.php paging(): limit is clamped to 100
const ACTIVITY_KINDS = ["sms.recipient.sent_reported", "sms.recipient.skipped", "sms.campaign.create", "sms.consent", "report.create"] as const;
const DIRECT_ONLY_ROLES = ["sales_manager", "sales_rep"]; // php-backend/LEAD-ACCESS.md + rbac.php scopeSqlFor

type CampaignRow = { id: string; title: string; status: QueueStatus; createdAt: string; pending: number; sentReported: number; skipped: number };
type DetailRecipient = { recipientId: string; leadId: string; status: RecipientStatus; skipReason: SkipReason | null; fullName: string; companyName: string | null };
type ActivityRow = { id: string; kind: string; label: string; detail: string | null; actorName: string | null; leadId: string | null; createdAt: string };
type PreferenceRow = { status: "unknown" | "granted" | "revoked"; source: ConsentSource | null; documentedAt?: string | null };

/** Maps any thrown error to a HostResult. Mutations that lost the connection are «uncertain», never success. */
function toFailure(error: unknown, mutation: boolean): HostResult<never> {
  if (error instanceof RequestError) return failed(error.message, error.status >= 500, String(error.status));
  if (mutation && error instanceof TypeError) return uncertain("اتصال قطع شد؛ ممکن است ثبت انجام شده باشد. وضعیت را بازخوانی کنید.");
  return failed(reason(error), true);
}
async function run<T>(mutation: boolean, fn: () => Promise<T>): Promise<HostResult<T>> {
  try { return ok(await fn()); } catch (error) { return toFailure(error, mutation); }
}
const unavailable = (): HostResult<never> => failed("مرکز پیامک فقط در بک‌اند PHP فعال است.", false, "php_only");
const resourceFrom = <T,>(state: { data: T | null; error: string; loading: boolean }): Resource<T> =>
  state.loading ? { status: "loading", data: null } : state.error ? { status: "error", data: null, error: state.error } : { status: "ready", data: state.data };

function scopeLabel(session: Session): string {
  if (DIRECT_ONLY_ROLES.includes(session.user.role)) return "فقط لیدهای تخصیص‌یافته به شما";
  if (session.user.dataScope === "all") return "همهٔ پرونده‌های قابل‌دسترسی";
  if (session.user.dataScope === "team") return "پرونده‌های تیم شما";
  return "فقط پرونده‌های قابل‌دسترسی شما";
}

function mapActivity(row: ActivityRow, leadNames: Map<string, string>): CommunicationEvent | null {
  const map: Partial<Record<string, [CommunicationEventKind, "sms" | "call", EventVerification]>> = {
    "sms.recipient.sent_reported": ["sms_sent_reported", "sms", "operator_reported"],
    "sms.recipient.skipped": ["sms_skipped", "sms", "server_record"],
    "sms.campaign.create": ["queue_created", "sms", "server_record"],
    "sms.consent": ["consent_updated", "sms", "server_record"],
    "report.create": ["call_logged", "call", "operator_reported"],
  };
  const mapped = map[row.kind];
  if (!mapped) return null;
  const [kind, channel, verification] = mapped;
  const detail = row.detail ?? "";
  const consent = kind === "consent_updated" ? (detail.startsWith("granted") ? "رضایت فعال" : "رضایت لغو شده") : null;
  const count = kind === "queue_created" ? detail.split(":").pop() : null;
  return {
    id: row.id, kind, channel, verification, occurredAt: row.createdAt, leadId: row.leadId,
    leadName: row.leadId ? leadNames.get(row.leadId) ?? null : null, actorId: null, actorName: row.actorName,
    outcome: consent, note: count ? `گیرنده‌ها: ${count}` : null, source: "server",
  };
}

export function CommunicationsHost({ session, toast, openLead, initialView, initialLeadId, initialQueueId, navigationToken, onViewChange }: {
  session: Session; toast: OnToast; openLead: (id: string) => void;
  initialView?: CommunicationsView; initialLeadId?: string | null; initialQueueId?: string | null;
  navigationToken?: number; onViewChange?: (view: CommunicationsView) => void;
}) {
  const [rev, setRev] = useState({ templates: 0, queues: 0, leads: 0, history: 0 });
  const bump = (section: keyof typeof rev) => setRev((current) => ({ ...current, [section]: current[section] + 1 }));
  const rights = session.rights;
  const smsEnabled = phpMode && !!rights.sms;

  // Reads (real endpoints)
  const templatesRes = useRemote<{ data: { id: string; title: string; body: string; active: number | string; createdBy?: string | null; updatedAt?: string | null }[] }>(smsEnabled ? "/api/sms/templates" : null, rev.templates);
  const queuesRes = useRemote<{ data: CampaignRow[] }>(smsEnabled ? "/api/sms/campaigns" : null, rev.queues);
  const leadsRes = useRemote<ListResult>(`/api/leads?${new URLSearchParams({ limit: String(LEAD_LIMIT), page: "1" })}`, rev.leads);
  const [extraLeads, setExtraLeads] = useState<CommLead[]>([]);
  const [loadedLeadPage, setLoadedLeadPage] = useState(1);
  const leadLoadGeneration = useRef(0);
  const leadPageBusy = useRef<number | null>(null);

  const queues = useMemo<SmsQueue[] | null>(() => queuesRes.data?.data.map((q) => ({
    id: q.id, title: q.title, status: q.status, createdAt: q.createdAt, pending: q.pending, sentReported: q.sentReported, skipped: q.skipped,
    manageable: true, // the list endpoint returns only the caller's campaigns (manage: all); pause/cancel are re-checked by the server
  })) ?? null, [queuesRes.data]);
  const queuesRef = useRef<SmsQueue[] | null>(queues);
  useEffect(() => { queuesRef.current = queues; }, [queues]);
  const leads = useMemo(() => {
    const byId = new Map<string, CommLead>();
    for (const lead of [...((leadsRes.data?.data ?? []) as CommLead[]), ...extraLeads]) byId.set(lead.id, lead);
    return [...byId.values()];
  }, [leadsRes.data, extraLeads]);
  const leadNames = useMemo(() => new Map(leads.map((l) => [l.id, l.fullName])), [leads]);

  // Activity history: real GET /api/activity (reports right). Client-side kind filter keeps both backends correct.
  const historyKey = `${rev.history}|${rights.reports ? 1 : 0}`;
  const [historyState, setHistoryState] = useState<{ key: string; error?: string; data: CommunicationEvent[] }>({ key: "", data: [] });
  useEffect(() => {
    if (!rights.reports) return;
    let live = true;
    (async () => {
      try {
        const rows: CommunicationEvent[] = [];
        for (const kind of ACTIVITY_KINDS) {
          const res = await request<{ data: ActivityRow[] }>(`/api/activity?${new URLSearchParams({ kind, limit: "40" })}`);
          for (const row of res.data) { if (row.kind !== kind) continue; const event = mapActivity(row, leadNames); if (event) rows.push(event); }
        }
        rows.sort((x, y) => y.occurredAt.localeCompare(x.occurredAt));
        if (live) setHistoryState({ key: historyKey, data: rows });
      } catch (error) { if (live) setHistoryState({ key: historyKey, error: reason(error), data: [] }); }
    })();
    return () => { live = false; };
  }, [historyKey, rights.reports, leadNames]);
  const history: Resource<CommunicationEvent[]> = !rights.reports ? { status: "ready", data: [] }
    : historyState.key !== historyKey ? { status: "loading", data: null }
    : historyState.error ? { status: "error", data: null, error: historyState.error }
    : { status: "ready", data: historyState.data };

  const loadMoreLeads = (): Promise<HostResult<void>> => run(false, async () => {
    const pagination = leadsRes.data?.pagination;
    if (!pagination) throw new Error("اطلاعات صفحه‌بندی لیدها در دسترس نیست.");
    if (loadedLeadPage >= pagination.totalPages) return;
    const generation = leadLoadGeneration.current;
    if (leadPageBusy.current === generation) return;
    leadPageBusy.current = generation;
    const nextPage = loadedLeadPage + 1;
    try {
      const params = new URLSearchParams({ limit: String(LEAD_LIMIT), page: String(nextPage) });
      const response = await request<ListResult>(`/api/leads?${params}`);
      if (generation !== leadLoadGeneration.current) return;
      if (response.pagination.page !== nextPage) throw new Error("میزبان صفحهٔ درخواستی لیدها را برنگرداند.");
      setExtraLeads((current) => {
        const byId = new Map(current.map((lead) => [lead.id, lead]));
        for (const lead of response.data as CommLead[]) byId.set(lead.id, lead);
        return [...byId.values()];
      });
      setLoadedLeadPage(nextPage);
    } finally { if (leadPageBusy.current === generation) leadPageBusy.current = null; }
  });

  const actions: CommunicationsActions = {
    saveTemplate: (input) => smsEnabled ? run(true, async () => {
      await request("/api/sms/templates", json(input.id ? "PATCH" : "POST", { id: input.id, title: input.title, body: input.body, active: input.active, requestId: input.requestId }));
    }) : Promise.resolve(unavailable()),
    setTemplateActive: (id, active) => {
      const template = templatesRes.data?.data.find((t) => t.id === id);
      if (!template) return Promise.resolve(failed("قالب در فهرست بارگذاری‌شده پیدا نشد؛ فهرست را تازه کنید.", true));
      return run(true, async () => { await request("/api/sms/templates", json("PATCH", { id, title: template.title, body: template.body, active })); });
    },
    deleteTemplate: (id) => run(true, async () => { await request(`/api/sms/templates/${encodeURIComponent(id)}`, json("DELETE", {})); }),
    createQueue: (input) => run(true, async () => {
      const res = await request<{ data: { id: string } }>("/api/sms/campaigns", json("POST", {
        requestId: input.requestId, title: input.title, templateId: input.templateId, messageBody: input.templateId ? undefined : input.messageBody, leadIds: input.leadIds,
      }));
      return { id: res.data.id };
    }),
    loadQueue: (id) => run(false, async () => {
      const res = await request<{ data: { id: string; title: string; status: QueueStatus; recipients: DetailRecipient[]; pending: number; sentReported: number; skipped: number } }>(`/api/sms/campaigns/${encodeURIComponent(id)}`);
      const listed = queuesRef.current?.find((q) => q.id === id);
      const recipients: QueueRecipient[] = res.data.recipients.map((r) => ({ recipientId: r.recipientId, leadId: r.leadId, fullName: r.fullName, companyName: r.companyName, status: r.status, skipReason: r.skipReason }));
      return { id, title: res.data.title, status: res.data.status, createdAt: listed?.createdAt, pending: res.data.pending, sentReported: res.data.sentReported, skipped: res.data.skipped, manageable: true, recipients };
    }),
    loadDraft: (queueId, recipientId) => run(false, async () => {
      const res = await request<{ data: RecipientDraft }>(`/api/sms/campaigns/${encodeURIComponent(queueId)}/recipients/${encodeURIComponent(recipientId)}/draft`);
      return res.data;
    }),
    updateRecipient: (queueId, recipientId, update) => run(true, async () => {
      await request(`/api/sms/campaigns/${encodeURIComponent(queueId)}/recipients/${encodeURIComponent(recipientId)}`, json("PATCH", update));
    }),
    commandQueue: (queueId, command) => run(true, async () => {
      await request(`/api/sms/campaigns/${encodeURIComponent(queueId)}`, json("PATCH", { action: command }));
    }),
    loadConsents: (leadIds) => {
      if (!smsEnabled) return Promise.resolve(unavailable());
      return run(false, async () => {
        const out: ConsentMap = {};
        for (let i = 0; i < leadIds.length; i += 6) { // small batches: the server has no bulk preference read
          const batch = leadIds.slice(i, i + 6);
          const rows = await Promise.all(batch.map((id) => request<{ data: PreferenceRow }>(`/api/sms/preferences/${encodeURIComponent(id)}`).then((res) => [id, res.data] as const)));
          for (const [id, pref] of rows) out[id] = { status: pref.status, source: pref.source, documentedAt: pref.documentedAt ?? null };
        }
        return out;
      });
    },
    loadMoreLeads,
    logCallResult: (leadId, input: CallResultInput) => run(true, async () => {
      await request(`/api/leads/${encodeURIComponent(leadId)}/followup`, json("POST", input));
    }),
    openLead,
    reload: (section) => {
      if (section === "consents") return;
      if (section === "leads") { leadLoadGeneration.current += 1; setExtraLeads([]); setLoadedLeadPage(1); }
      bump(section);
    },
    toast: (message, kind) => toast(message, kind === "info" ? "success" : kind),
  };

  const capabilities: CommunicationsCapabilities = {
    viewLeads: true, // GET /api/leads applies the server scope (read.php records + scopeSql)
    viewTemplates: smsEnabled,
    manageTemplates: smsEnabled && !!(rights.sms_templates || rights.manage),
    prepareSingle: smsEnabled,
    prepareGroup: smsEnabled,
    openDialer: true, // tel: is rendered for any visible, non-archived lead (LeadDialogs.tsx Dossier), no extra right
    logCall: true, // «ثبت پیگیری» is shown for any non-archived lead; server checks lead scope + archive status (crm.php)
    viewHistory: !!rights.reports, // GET /api/activity requires reports (management.php)
    viewReports: !!(rights.reports || rights.personal_reports),
    manageQueues: smsEnabled, // list shows only the caller's campaigns (manage: all); server re-checks owner on each action
  };

  const communicationsSession: CommunicationsSession = {
    user: { id: session.user.id, name: session.user.name, role: session.user.role },
    forms: { callOutcomes: session.settings.config.forms.callOutcomes, contactStages: session.settings.config.forms.contactStages, quickActions: session.settings.config.forms.quickActions },
    requireFollowupDate: session.settings.requireFollowupDate,
  };

  return <CommunicationsFeature
    session={communicationsSession}
    capabilities={capabilities}
    templates={smsEnabled ? resourceFrom({ data: templatesRes.data?.data.map((t) => ({ ...t, active: Boolean(Number(t.active)) })) ?? null, error: templatesRes.error, loading: templatesRes.loading }) : { status: "error", data: null, error: "مرکز پیامک فقط در بک‌اند PHP فعال است." }}
    leads={leadsRes.error ? { status: "error", data: null, error: leadsRes.error } : resourceFrom({ data: leadsRes.data ? leads : null, error: "", loading: leadsRes.loading })}
    leadsPagination={leadsRes.data ? { ...leadsRes.data.pagination, page: loadedLeadPage } : undefined}
    queues={smsEnabled ? resourceFrom({ data: queues, error: queuesRes.error, loading: queuesRes.loading }) : { status: "error", data: null, error: "مرکز پیامک فقط در بک‌اند PHP فعال است." }}
    history={history}
    team={session.profiles.map((u) => ({ id: u.id, name: u.name }))}
    actions={actions}
    initialView={initialView}
    initialLeadId={initialLeadId}
    initialQueueId={initialQueueId}
    navigationToken={navigationToken}
    onViewChange={onViewChange}
    scopeLabel={scopeLabel(session)}
    formatDate={displayDate}
    normalizeDay={normalizeDay}
    environment={{ deviceLinks: "auto" }}
  />;
}
