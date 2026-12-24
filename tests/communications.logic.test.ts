/**
 * Run (same runner as the reference repo, see README.md line 34 of the reference):
 *   node --import tsx --test src/communications/communications.logic.test.ts
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  attemptDeviceHandoff,
  buildSmsLink,
  buildTelLink,
  callablePhone,
  dialablePhone,
  extractVariables,
  filterHistory,
  filterLeads,
  filterTemplates,
  nextPendingRecipient,
  normalizeMobile,
  parseDuration,
  prepareRecipients,
  queueProgress,
  renderTemplate,
  smsSegments,
  summarizeRecipients,
  validateTemplateBody,
  type HandoffEnvironment,
} from "../src/components/dot/communications/communications.logic";
import type { CommLead, CommunicationEvent, QueueRecipient, SmsTemplate } from "../src/components/dot/communications/communications.types";

const lead = (over: Partial<CommLead> & { id: string }): CommLead => ({
  fullName: "نام آزمایشی", companyName: null, mobilePhone: null, landlinePhone: null, trackingCode: null, position: null, leadSource: null,
  province: null, city: null, neededProduct: null, projectUsage: null, contactStage: null, priority: null, nextAction: null, nextActionDate: null,
  lostReason: null, assignedTo: null, assigneeName: null, status: "active", ...over,
});

describe("phone normalisation (mirrors mobileKey / dialPhone in src/lib/jalali.ts)", () => {
  test("accepts Persian digits, +98 / 0098 / 98 prefixes and separators", () => {
    assert.equal(normalizeMobile("۰۹۱۲ ۳۴۵ ۶۷۸۹"), "09123456789");
    assert.equal(normalizeMobile("+98 912-345-6789"), "09123456789");
    assert.equal(normalizeMobile("00989123456789"), "09123456789");
    assert.equal(normalizeMobile("989123456789"), "09123456789");
  });
  test("rejects landlines, short and garbage values", () => {
    assert.equal(normalizeMobile("02188776655"), null);
    assert.equal(normalizeMobile("0912"), null);
    assert.equal(normalizeMobile(""), null);
    assert.equal(normalizeMobile(null), null);
  });
  test("dialablePhone keeps landlines for the dialer and prefers mobile for calls", () => {
    assert.equal(dialablePhone("021-8877 6655"), "02188776655");
    assert.equal(dialablePhone("abc"), null);
    assert.equal(callablePhone({ mobilePhone: "0912 000 0000", landlinePhone: "02100000000" }), "09120000000");
    assert.equal(callablePhone({ mobilePhone: "bad", landlinePhone: "02100000000" }), "02100000000");
  });
});

describe("template variables (mirrors smsValidateBody in php-backend/src/sms.php)", () => {
  test("extracts distinct variables in order", () => {
    assert.deepEqual(extractVariables("سلام {{name}} از {{company}} — {{name}}"), ["name", "company"]);
  });
  test("accepts only name/company by default and flags unknown + proposed variables", () => {
    assert.equal(validateTemplateBody("سلام {{name}} عزیز").ok, true);
    const unknown = validateTemplateBody("سلام {{nam}}");
    assert.equal(unknown.ok, false);
    assert.deepEqual(unknown.unknown, ["nam"]);
    const proposed = validateTemplateBody("کد شما {{trackingCode}}");
    assert.equal(proposed.ok, false);
    assert.deepEqual(proposed.notAccepted, ["trackingCode"]);
    assert.equal(validateTemplateBody("کد شما {{trackingCode}}", ["name", "company", "trackingCode"]).ok, true);
  });
  test("rejects empty, over-long and malformed braces", () => {
    assert.equal(validateTemplateBody("   ").ok, false);
    assert.equal(validateTemplateBody("x".repeat(2001)).ok, false);
    assert.equal(validateTemplateBody("سلام {{name}} }}").ok, false);
    assert.equal(validateTemplateBody("سلام {{name").ok, false);
  });
  test("renders real lead fields and leaves unresolved variables visible", () => {
    const l = lead({ id: "a", fullName: "سارا رضایی", companyName: "ساختمان نو" });
    assert.deepEqual(renderTemplate("{{name}} / {{company}}", l), { text: "سارا رضایی / ساختمان نو", unresolved: [] });
    assert.deepEqual(renderTemplate("{{name}} {{foo}}", l), { text: "سارا رضایی {{foo}}", unresolved: ["foo"] });
    assert.equal(renderTemplate("{{company}}", lead({ id: "b", companyName: null })).text, "");
    assert.equal(renderTemplate("{{name}}", null).text, "‹نام و نام خانوادگی›");
  });
  test("segment estimate distinguishes GSM and UCS-2", () => {
    assert.deepEqual(smsSegments("hello"), { chars: 5, segments: 1, encoding: "gsm" });
    assert.equal(smsSegments("س".repeat(70)).segments, 1);
    assert.equal(smsSegments("س".repeat(71)).segments, 2);
    assert.equal(smsSegments("").segments, 0);
  });
});

describe("recipient preparation (same rule order as POST /api/sms/campaigns)", () => {
  const leads = [
    lead({ id: "ok", mobilePhone: "09120000001" }),
    lead({ id: "bad-phone", mobilePhone: "021-1234" }),
    lead({ id: "dup-a", mobilePhone: "0912 000 0002" }),
    lead({ id: "dup-b", mobilePhone: "+98 912 000 0002" }),
    lead({ id: "revoked", mobilePhone: "09120000003" }),
    lead({ id: "unknown", mobilePhone: "09120000004" }),
  ];
  const consents = {
    ok: { status: "granted" as const, source: "written" as const },
    "dup-a": { status: "granted" as const, source: "phone" as const },
    "dup-b": { status: "granted" as const, source: "phone" as const },
    revoked: { status: "revoked" as const, source: "phone" as const },
  };
  test("classifies invalid, duplicate (after normalisation), revoked and unknown consent", () => {
    const rows = prepareRecipients(leads, "سلام {{name}}", { consents });
    const by = Object.fromEntries(rows.map((r) => [r.lead.id, r]));
    assert.equal(by.ok.decision, "pending");
    assert.equal(by["bad-phone"].skipReason, "invalid_phone");
    assert.equal(by["dup-a"].skipReason, "duplicate_phone");
    assert.equal(by["dup-b"].skipReason, "duplicate_phone");
    assert.equal(by.revoked.skipReason, "consent_revoked");
    assert.equal(by.unknown.skipReason, "consent_unknown");
  });
  test("never assumes consent when the host has no consent data", () => {
    const rows = prepareRecipients([leads[0]], "x", {});
    assert.equal(rows[0].skipReason, "consent_unknown");
  });
  test("summary counts respect manual removal and the 1000 limit", () => {
    const rows = prepareRecipients(leads, "سلام {{name}} {{zzz}}", { consents });
    rows[1].removed = true;
    const s = summarizeRecipients(rows);
    assert.equal(s.selected, 6);
    assert.equal(s.removed, 1);
    assert.equal(s.kept, 5);
    assert.equal(s.pending, 1);
    assert.equal(s.duplicatePhone, 2);
    assert.equal(s.invalidPhone, 0);
    assert.equal(s.unresolved, 5);
    assert.equal(s.overLimit, false);
  });
});

describe("device hand-off", () => {
  test("builds the same link formats as the reference UI", () => {
    assert.equal(buildSmsLink("09120000001", "سلام"), "sms:09120000001?body=%D8%B3%D9%84%D8%A7%D9%85");
    assert.equal(buildSmsLink("09120000001", "a b", "&"), "sms:09120000001&body=a%20b");
    assert.equal(buildTelLink("02188776655"), "tel:02188776655");
  });
  const env = (hide: boolean): HandoffEnvironment & { navigated: string[] } => {
    const listeners: (() => void)[] = [];
    const navigated: string[] = [];
    return {
      navigated,
      navigate: (url) => { navigated.push(url); if (hide) setTimeout(() => listeners.forEach((l) => l()), 5); },
      onHidden: (cb) => { listeners.push(cb); return () => { const i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); }; },
    };
  };
  test("reports opened_likely when the page is hidden, open_unconfirmed otherwise, unsupported without env", async () => {
    const likely = env(true);
    assert.equal(await attemptDeviceHandoff("sms:1", likely, 200), "opened_likely");
    assert.deepEqual(likely.navigated, ["sms:1"]);
    assert.equal(await attemptDeviceHandoff("sms:1", env(false), 50), "open_unconfirmed");
    assert.equal(await attemptDeviceHandoff("sms:1", null), "unsupported");
  });
});

describe("queue helpers", () => {
  const recipients: QueueRecipient[] = [
    { recipientId: "r1", leadId: "l1", fullName: "الف", companyName: null, status: "sent_reported", skipReason: null },
    { recipientId: "r2", leadId: "l2", fullName: "ب", companyName: null, status: "pending", skipReason: null },
    { recipientId: "r3", leadId: "l3", fullName: "ج", companyName: null, status: "skipped", skipReason: "invalid_phone" },
    { recipientId: "r4", leadId: "l4", fullName: "د", companyName: null, status: "pending", skipReason: null },
  ];
  test("nextPendingRecipient walks forward and wraps", () => {
    assert.equal(nextPendingRecipient(recipients)?.recipientId, "r2");
    assert.equal(nextPendingRecipient(recipients, "r2")?.recipientId, "r4");
    assert.equal(nextPendingRecipient(recipients, "r4")?.recipientId, "r2");
    assert.equal(nextPendingRecipient(recipients.map((r) => ({ ...r, status: "skipped" as const }))), null);
  });
  test("queueProgress", () => {
    assert.deepEqual(queueProgress({ pending: 2, sentReported: 1, skipped: 1 }), { total: 4, done: 2, percent: 50 });
    assert.deepEqual(queueProgress({ pending: 0, sentReported: 0, skipped: 0 }), { total: 0, done: 0, percent: 0 });
  });
});

describe("filters", () => {
  const templates: SmsTemplate[] = [
    { id: "t1", title: "خوش‌آمد", body: "سلام {{name}}", active: true, category: "پیگیری" },
    { id: "t2", title: "یادآوری جلسه", body: "جلسه فردا", active: false, category: "جلسه" },
  ];
  test("filterTemplates by query, active state and category", () => {
    assert.equal(filterTemplates(templates, { query: "جلسه", category: "", active: "" }).length, 1);
    assert.equal(filterTemplates(templates, { query: "", category: "", active: "active" })[0].id, "t1");
    assert.equal(filterTemplates(templates, { query: "", category: "جلسه", active: "" })[0].id, "t2");
  });
  test("filterLeads matches name, company, tracking code and digits of phone", () => {
    const leads = [lead({ id: "1", fullName: "علی", companyName: "بتن", mobilePhone: "09121112233", trackingCode: "SZ-10" }), lead({ id: "2", fullName: "رضا" })];
    assert.equal(filterLeads(leads, "بتن")[0].id, "1");
    assert.equal(filterLeads(leads, "۱۱۱۲۲")[0].id, "1");
    assert.equal(filterLeads(leads, "sz-10").length, 1);
    assert.equal(filterLeads(leads, "").length, 2);
  });
  test("filterHistory applies every filter and sorts newest first", () => {
    const events: CommunicationEvent[] = [
      { id: "e1", kind: "sms_app_opened", channel: "sms", verification: "device_handoff_only", occurredAt: "2026-12-20T10:00:00Z", leadId: "l1", leadName: "الف", actorId: "u1", actorName: "کارشناس", templateId: "t1", source: "local_session" },
      { id: "e2", kind: "call_logged", channel: "call", verification: "operator_reported", occurredAt: "2026-12-22T10:00:00Z", leadId: "l2", leadName: "ب", actorId: "u2", actorName: "مدیر", outcome: "عدم پاسخ", source: "server" },
      { id: "e3", kind: "sms_sent_reported", channel: "sms", verification: "operator_reported", occurredAt: "2026-12-21T10:00:00Z", leadId: "l1", leadName: "الف", actorId: "u1", actorName: "کارشناس", templateId: "t1", source: "server" },
    ];
    const base = { from: "", to: "", actorId: "", leadId: "", channel: "" as const, templateId: "", outcome: "", verification: "" as const, query: "" };
    assert.deepEqual(filterHistory(events, base).map((e) => e.id), ["e2", "e3", "e1"]);
    assert.deepEqual(filterHistory(events, { ...base, verification: "device_handoff_only" }).map((e) => e.id), ["e1"]);
    assert.deepEqual(filterHistory(events, { ...base, from: "2026-12-21", to: "2026-12-21" }).map((e) => e.id), ["e3"]);
    assert.deepEqual(filterHistory(events, { ...base, outcome: "عدم پاسخ" }).map((e) => e.id), ["e2"]);
    assert.deepEqual(filterHistory(events, { ...base, actorId: "u1", channel: "sms", templateId: "t1" }).length, 2);
    assert.deepEqual(filterHistory(events, { ...base, query: "مدیر" }).map((e) => e.id), ["e2"]);
  });
});

describe("duration input (PROPOSED field)", () => {
  test("parses mm:ss, plain seconds and Persian digits", () => {
    assert.equal(parseDuration("3:20"), 200);
    assert.equal(parseDuration("۳:۲۰"), 200);
    assert.equal(parseDuration("45"), 45);
    assert.equal(parseDuration("3:75"), null);
    assert.equal(parseDuration("abc"), null);
    assert.equal(parseDuration(""), null);
  });
});

import { can, CAPABILITY_LABELS, createSingleFlight, failed, normalizeJalaliDay, normalizeResult, ok, tehranDateKey, uncertain } from "../src/components/dot/communications/communications.logic";

describe("host boundary and access", () => {
  test("missing capability is denied; role name is irrelevant", () => {
    assert.equal(can(undefined, "openDialer"), false);
    assert.equal(can({ viewLeads: true } as never, "viewLeads"), true);
    assert.equal(can({ viewLeads: true } as never, "manageTemplates"), false);
    assert.ok(CAPABILITY_LABELS.openDialer.includes("شماره‌گیر"));
  });
  test("explicit success, error and uncertainty are distinct", () => {
    assert.equal(normalizeResult(ok(1)).status, "success");
    assert.equal(normalizeResult(failed("x")).status, "error");
    assert.equal(normalizeResult(uncertain("x", "id")).status, "uncertain");
    assert.equal(normalizeResult({ data: 1 }).status, "error");
    assert.equal(normalizeResult({ status: "success" }).status, "error");
  });
  test("single-flight prevents a second request while first is pending", async () => {
    const run = createSingleFlight<number>(); let calls = 0;
    const fn = async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return ok(7); };
    const first = run(fn); const second = run(fn);
    assert.equal(await second, null); assert.deepEqual(await first, ok(7)); assert.equal(calls, 1);
    assert.deepEqual(await run(async () => failed("retryable")), failed("retryable"));
    assert.deepEqual(await run(async () => uncertain("check first", "req")), uncertain("check first", "req"));
  });
  test("thrown callback becomes error, never success", async () => {
    const run = createSingleFlight<void>(); const r = await run(async () => { throw new Error("network"); });
    assert.equal(r?.status, "error"); assert.equal(r?.status === "error" && r.message, "network");
  });
  test("Jalali dates are normalized; invalid month/day rejected", () => {
    assert.equal(normalizeJalaliDay("۱۴۰۵/۱۰/۳"), "1405/10/03");
    assert.equal(normalizeJalaliDay("1405-10-03"), "1405/10/03");
    assert.equal(normalizeJalaliDay("1405/13/01"), null);
    assert.equal(normalizeJalaliDay("1405/01/32"), null);
    assert.equal(normalizeJalaliDay("1403/12/30"), "1403/12/30");
    assert.equal(normalizeJalaliDay("1404/12/30"), null);
  });
  test("history date keys use Tehran, not UTC midnight", () => {
    assert.equal(tehranDateKey("2026-12-23T21:00:00Z"), "2026-12-24");
  });
});

describe("consent is never assumed", () => {
  test("missing consent data is skipped as consent_unknown, never pending", () => {
    const rows = prepareRecipients([lead({ id: "x", mobilePhone: "09120000001" })], "سلام", {});
    assert.equal(rows[0].decision, "skipped");
    assert.equal(rows[0].skipReason, "consent_unknown");
  });
});
