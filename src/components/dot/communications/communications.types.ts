/**
 * SAZA CRM Communications — typed host boundary.
 * Reference: main @ 4b1f10061bb3571853527a8e692003d48c616216 (v0.1.0-alpha.16).
 * No fetch, endpoint, role or database column is invented here.
 * Proposed contracts are described separately in api-contract.proposed.json.
 */
export type Resource<T> = { status: "idle" | "loading" | "ready" | "error" | "uncertain" | "forbidden"; data: T | null; error?: string | null };
export type LeadsPagination = { page: number; limit: number; total: number; totalPages: number };
export type HostResult<T> =
  | { status: "success"; data: T }
  | { status: "error"; message: string; retryable?: boolean; code?: string }
  | { status: "uncertain"; message: string; requestId?: string };
export type ToastFn = (message: string, kind?: "success" | "error" | "info") => void;

/** VERIFIED subset of Lead, src/types/crm.ts. Host must apply scopeSqlFor before passing leads. */
export type CommLead = {
  id: string; fullName: string; companyName: string | null; mobilePhone: string | null; landlinePhone: string | null;
  trackingCode: string | null; position: string | null; leadSource: string | null; province: string | null; city: string | null;
  neededProduct: string | null; projectUsage: string | null; contactStage: string | null; priority: string | null;
  nextAction: string | null; nextActionDate: string | null; lostReason: string | null; assignedTo: string | null;
  assigneeName?: string | null; status: string; updatedAt?: string;
};

/** VERIFIED: sms_contact_preferences (migration 010), sms.php. Missing data is never consent. */
export type ConsentStatus = "unknown" | "granted" | "revoked";
export type ConsentSource = "written" | "phone" | "in_person" | "existing_record";
export type ConsentState = { status: ConsentStatus; source: ConsentSource | null; documentedAt?: string | null };
export type ConsentMap = Record<string, ConsentState | undefined>;

export type SmsTemplate = {
  id: string; title: string; body: string; active: boolean; createdBy?: string | null; updatedAt?: string | null;
  /** PROPOSED: no category column in migration 009. Not editable in this UI. */
  category?: string | null;
};
export type TemplateInput = { id?: string; title: string; body: string; active: boolean; requestId: string };
export type TemplateVariable = { key: string; field: keyof CommLead; label: string; serverAccepted: boolean };

/** VERIFIED campaign vocabulary: migration 010 / sms.php. */
export type QueueStatus = "active" | "paused" | "completed" | "cancelled";
export type RecipientStatus = "pending" | "sent_reported" | "skipped";
export type SkipReason = "consent_unknown" | "consent_revoked" | "invalid_phone" | "duplicate_phone" | "operator_skipped";
export type QueueRecipient = { recipientId: string; leadId: string; fullName: string; companyName: string | null; status: RecipientStatus; skipReason: SkipReason | null; phone?: string | null; message?: string | null };
export type SmsQueue = {
  id: string; title: string; status: QueueStatus; createdAt?: string | null; createdBy?: string | null; createdByName?: string | null;
  templateId?: string | null; templateTitle?: string | null; messageBody?: string | null;
  pending: number; sentReported: number; skipped: number; recipients?: QueueRecipient[];
  /** Host-derived UI flag; not a database column. Server still enforces ownership. */
  manageable?: boolean;
};
export type QueueInput = { requestId: string; title: string; templateId: string | null; messageBody?: string; leadIds: string[] };
export type QueueCommand = "pause" | "resume" | "cancel";
export type RecipientUpdate = { status: "sent_reported"; confirmedByOperator: true } | { status: "skipped" };
export type RecipientDraft = { recipientId: string; leadId: string; name: string; phone: string; message: string };
export type PreparedRecipient = { lead: CommLead; phone: string | null; decision: "pending" | "skipped"; skipReason: SkipReason | null; preview: string; unresolved: string[]; removed: boolean };

/** Device hand-off is never delivery or call proof. */
export type HandoffOutcome = "opened_likely" | "open_unconfirmed" | "unsupported";
export type HandoffStep = "ready" | "app_opened" | "open_unconfirmed" | "sent_reported" | "skipped";
export type HandoffRecord = { channel: "sms" | "call"; leadId: string; queueId?: string | null; recipientId?: string | null; templateId?: string | null; outcome: HandoffOutcome; occurredAt: string };

/** VERIFIED: POST /api/leads/:id/followup body (LeadDialogs.tsx / crm.php). */
export type CallResultInput = { requestId: string; callOutcome: string; stageAtTime: string; notes: string; lostReason: string; nextAction: string; nextActionDate: string };

/** PROPOSED unified history DTO. Per-lead followups exist; an aggregate endpoint does not. */
export type CommunicationChannel = "sms" | "call";
export type CommunicationEventKind = "sms_app_opened" | "sms_open_unconfirmed" | "sms_sent_reported" | "sms_skipped" | "queue_created" | "dialer_opened" | "dialer_open_unconfirmed" | "call_logged" | "consent_updated";
export type EventVerification = "device_handoff_only" | "operator_reported" | "server_record";
export type CommunicationEvent = {
  id: string; kind: CommunicationEventKind; channel: CommunicationChannel; verification: EventVerification; occurredAt: string;
  leadId: string | null; leadName: string | null; actorId: string | null; actorName: string | null; templateId?: string | null;
  templateTitle?: string | null; queueId?: string | null; queueTitle?: string | null; outcome?: string | null; note?: string | null;
  source: "server" | "local_session" | "demo";
};
export type HistoryFilters = { from: string; to: string; actorId: string; leadId: string; channel: "" | CommunicationChannel; templateId: string; outcome: string; verification: "" | EventVerification; query: string };
export type TeamMember = { id: string; name: string };
export type CommunicationsSession = {
  user: { id: string; name: string; role: string };
  /** Role is display-only. Never use it to infer an operation permission. */
  forms: { callOutcomes: string[]; contactStages: string[]; quickActions: string[] };
  requireFollowupDate: boolean;
};

/**
 * Explicit HOST capabilities (not PHP roles). Missing or false = denied.
 * See ACCESS-MATRIX.md for verified mappings and the proposed openDialer / unified-history contracts.
 */
export type CommunicationsCapabilities = {
  viewLeads: boolean; viewTemplates: boolean; manageTemplates: boolean; prepareSingle: boolean; prepareGroup: boolean;
  openDialer: boolean; logCall: boolean; viewHistory: boolean; viewReports: boolean; manageQueues?: boolean;
};

export type CommunicationsActions = {
  saveTemplate: (input: TemplateInput) => Promise<HostResult<void>>;
  deleteTemplate: (id: string) => Promise<HostResult<void>>;
  setTemplateActive: (id: string, active: boolean) => Promise<HostResult<void>>;
  createQueue: (input: QueueInput) => Promise<HostResult<{ id: string }>>;
  loadQueue: (id: string) => Promise<HostResult<SmsQueue>>;
  loadDraft: (queueId: string, recipientId: string) => Promise<HostResult<RecipientDraft>>;
  updateRecipient: (queueId: string, recipientId: string, update: RecipientUpdate) => Promise<HostResult<void>>;
  commandQueue: (queueId: string, command: QueueCommand) => Promise<HostResult<void>>;
  /** Read-only: GET /api/sms/preferences/{leadId} per lead (PHP backend). Missing callback = consent unknown. */
  loadConsents?: (leadIds: string[]) => Promise<HostResult<ConsentMap>>;
  /** Load the next server-paged leads batch without dropping already loaded rows or selected IDs. */
  loadMoreLeads?: () => Promise<HostResult<void>>;
  logCallResult: (leadId: string, input: CallResultInput) => Promise<HostResult<void>>;
  /** PROPOSED: optional persistence; absence means local-session only. */
  recordHandoff?: (record: HandoffRecord) => Promise<HostResult<void>>;
  openLead: (leadId: string) => void;
  openReports?: () => void;
  reload: (section: "templates" | "queues" | "leads" | "history" | "consents") => void;
  toast?: ToastFn;
};

export type CommunicationsView = "overview" | "templates" | "compose" | "queues" | "call" | "history";
export type CommunicationsFeatureProps = {
  session: CommunicationsSession; capabilities: CommunicationsCapabilities;
  templates: Resource<SmsTemplate[]>; leads: Resource<CommLead[]>; queues: Resource<SmsQueue[]>; history: Resource<CommunicationEvent[]>;
  /** Server paging from GET /api/leads; this module displays only rows loaded so far. */
  leadsPagination?: LeadsPagination;
  consents?: ConsentMap; team?: TeamMember[]; actions: CommunicationsActions;
  initialView?: CommunicationsView; initialLeadId?: string | null; initialQueueId?: string | null;
  initialMode?: "single" | "group"; initialSelectedIds?: string[];
  /** Optional host navigation revision to reset deep-link state without clearing local history. */
  navigationToken?: number;
  /** Host-supplied human-readable scope (e.g. «فقط لیدهای تخصیص‌یافته به شما»). Never inferred from role name. */
  scopeLabel?: string;
  onViewChange?: (view: CommunicationsView) => void;
  allowedVariables?: string[]; formatDate?: (iso: string) => string; normalizeDay?: (value: string) => string | null;
  environment?: { deviceLinks?: "auto" | "unsupported" };
  demoBanner?: string | null;
};
