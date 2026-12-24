/**
 * Server-render checks for the Communications module (no browser, no demo data, no CSS loader).
 * Run from the SAZA CRM root:
 *   node --import tsx --test tests/communications.render.test.tsx
 */
import * as React from "react";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CommunicationsFeature } from "../src/components/dot/communications/CommunicationsFeature";
import { ok } from "../src/components/dot/communications/communications.logic";
import type { CommLead, CommunicationsCapabilities, CommunicationsFeatureProps, CommunicationsSession, CommunicationsView, Resource, SmsTemplate } from "../src/components/dot/communications/communications.types";

const session: CommunicationsSession = {
  user: { id: "u-1", name: "کارشناس نمونه", role: "sales_rep" },
  forms: { callOutcomes: ["پاسخ داد و مذاکره شد", "عدم پاسخ"], contactStages: ["تماس اولیه", "از دست رفته"], quickActions: ["تماس مجدد"] },
  requireFollowupDate: false,
};
const capabilities: CommunicationsCapabilities = { viewLeads: true, viewTemplates: true, manageTemplates: false, prepareSingle: true, prepareGroup: true, openDialer: true, logCall: true, viewHistory: false, viewReports: false, manageQueues: true };
const lead = (id: string, name: string, mobile: string | null): CommLead => ({ id, fullName: name, companyName: "شرکت نمونه", mobilePhone: mobile, landlinePhone: null, trackingCode: null, position: null, leadSource: null, province: null, city: "تهران", neededProduct: null, projectUsage: null, contactStage: "تماس اولیه", priority: null, nextAction: null, nextActionDate: null, lostReason: null, assignedTo: "u-1", assigneeName: "کارشناس نمونه", status: "active" });
const templates: SmsTemplate[] = [{ id: "t-1", title: "قالب آزمون", body: "سلام {{name}}", active: true }, { id: "t-2", title: "متغیر نامعتبر", body: "سلام {{نام}}", active: true }];
const leads = [lead("l-1", "رضا احمدی", "09121112222"), lead("l-2", "لیلا کریمی", null)];
const ready = <T,>(data: T): Resource<T> => ({ status: "ready", data });
const actions: CommunicationsFeatureProps["actions"] = {
  saveTemplate: async () => ok(undefined), deleteTemplate: async () => ok(undefined), setTemplateActive: async () => ok(undefined),
  createQueue: async () => ok({ id: "q-1" }), loadQueue: async () => ok({ id: "q-1", title: "صف", status: "active", createdAt: null, pending: 0, sentReported: 0, skipped: 0, manageable: true, recipients: [] }),
  loadDraft: async () => ok({ recipientId: "r", leadId: "l", name: "n", phone: "09120000000", message: "m" }), updateRecipient: async () => ok(undefined),
  commandQueue: async () => ok(undefined), logCallResult: async () => ok(undefined), openLead: () => undefined, reload: () => undefined,
};

function render(over: Partial<CommunicationsFeatureProps> = {}, view: CommunicationsView = "overview") {
  return renderToStaticMarkup(<CommunicationsFeature session={session} capabilities={capabilities} templates={ready(templates)} leads={ready(leads)} queues={ready([])} history={ready([])} actions={actions} initialView={view} {...over} />);
}

describe("communications views render", () => {
  for (const view of ["overview", "templates", "compose", "queues", "call", "history"] as CommunicationsView[]) {
    test(`view ${view}`, () => {
      const html = render({}, view);
      assert.ok(html.includes("مرکز ارتباطات"));
      assert.ok(html.includes(`id="saza-comm-panel-${view === "compose" || view === "call" ? "overview" : view}"`));
    });
  }
  test("no control offers bulk or automatic sending", () => {
    for (const view of ["overview", "compose", "queues"] as CommunicationsView[]) {
      const html = render({}, view);
      assert.ok(!/<button[^>]*>[^<]*ارسال همه/.test(html));
      assert.ok(!/<button[^>]*>[^<]*ارسال خودکار/.test(html));
    }
  });
  test("recipient picker exposes server paging and explains loaded-only search", () => {
    const html = render({ initialMode: "group", leadsPagination: { page: 1, limit: 100, total: 245, totalPages: 3 }, actions: { ...actions, loadMoreLeads: async () => ok(undefined) } }, "compose");
    assert.ok(html.includes("بارگذاری ۱۰۰ پروندهٔ بعدی"));
    assert.ok(html.includes("جست‌وجو در پرونده‌های بارگذاری‌شده انجام می‌شود"));
    assert.ok(html.includes("انتخاب همهٔ نتایج"));
  });
  test("call picker exposes paging and explains loaded-only search", () => {
    const html = render({ leadsPagination: { page: 1, limit: 100, total: 245, totalPages: 3 }, actions: { ...actions, loadMoreLeads: async () => ok(undefined) } }, "call");
    assert.ok(html.includes("بارگذاری ۱۰۰ پروندهٔ بعدی"));
    assert.ok(html.includes("برای دیدن موارد بیشتر، صفحهٔ بعدی را بارگذاری کنید"));
  });
  test("overview explains its today-only follow-up search", () => {
    const html = render({}, "overview");
    assert.ok(html.includes("این نما فقط پیگیری‌های امروز را جست‌وجو می‌کند"));
  });
});

describe("data states", () => {
  test("loading, empty and error are distinct", () => {
    assert.ok(render({ templates: { status: "loading", data: null } }, "templates").includes("در حال دریافت قالب‌ها"));
    assert.ok(render({ templates: ready([]) }, "templates").includes("قالبی ثبت نشده است"));
    const err = render({ templates: { status: "error", data: null, error: "خطای آزمایشی" } }, "templates");
    assert.ok(err.includes("خطای آزمایشی") && err.includes("تلاش دوباره"));
  });
  test("forbidden resource is explained, not blank", () => {
    assert.ok(render({ leads: { status: "forbidden", data: null, error: "مجاز نیست" } }, "compose").includes("دسترسی ندارید"));
  });
});

describe("capabilities", () => {
  test("missing sms capability removes preparation with a stated reason", () => {
    const html = render({ capabilities: { ...capabilities, prepareSingle: false, prepareGroup: false } }, "compose");
    assert.ok(html.includes("این عمل در دسترس نیست") && html.includes("به حق sms نیاز دارد"));
  });
  test("history without reports right explains the missing right", () => {
    assert.ok(render({}, "history").includes("نیازمند حق reports"));
  });
  test("template editing is blocked without sms_templates or manage", () => {
    const html = render({}, "templates");
    assert.ok(html.includes("sms_templates") && !html.includes(">قالب جدید<"));
  });
});

describe("unknown template variables", () => {
  test("unknown variable is flagged in the template list", () => {
    assert.ok(render({}, "templates").includes("نیازمند بررسی"));
  });
});
