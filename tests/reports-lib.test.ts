import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { closeRate, parseReportFilters, ReportInputError, reportToCsv, reportWindow, safeCsvCell, type ReportData } from "@/lib/reports";

const params = (query: Record<string, string>) => new URLSearchParams(query);

describe("parseReportFilters", () => {
  test("defaults to the last 30 Tehran days ending today", () => {
    const filters = parseReportFilters(params({}), "2026-05-30");
    assert.deepEqual(filters, { from: "2026-05-01", to: "2026-05-30", assignedTo: "all", status: "all" });
  });

  test("rejects malformed, impossible and reversed dates", () => {
    assert.throws(() => parseReportFilters(params({ from: "2026/05/01" })), ReportInputError);
    assert.throws(() => parseReportFilters(params({ from: "2026-02-30", to: "2026-03-01" })), ReportInputError);
    assert.throws(() => parseReportFilters(params({ from: "2026-05-10", to: "2026-05-01" })), ReportInputError);
  });

  test("limits the span to fewer than 366 days", () => {
    assert.throws(() => parseReportFilters(params({ from: "2025-01-01", to: "2026-01-02" })), ReportInputError);
    assert.doesNotThrow(() => parseReportFilters(params({ from: "2025-01-01", to: "2026-01-01" })));
    assert.doesNotThrow(() => parseReportFilters(params({ from: "2025-01-01", to: "2025-12-31" })));
  });

  test("validates status and assignee", () => {
    assert.throws(() => parseReportFilters(params({ status: "deleted" })), ReportInputError);
    assert.throws(() => parseReportFilters(params({ assignedTo: "not-a-uuid" })), ReportInputError);
    const filters = parseReportFilters(params({ assignedTo: "0190F3A2-0000-4000-8000-000000000001" }));
    assert.equal(filters.assignedTo, "0190f3a2-0000-4000-8000-000000000001");
    assert.equal(parseReportFilters(params({ assignedTo: "unassigned" })).assignedTo, "unassigned");
  });
});

describe("reportWindow", () => {
  test("converts Tehran calendar days (UTC+03:30) to UTC bounds", () => {
    const window = reportWindow({ from: "2026-05-01", to: "2026-05-01", assignedTo: "all", status: "all" });
    assert.equal(window.start, "2026-04-30 20:30:00");
    assert.equal(window.stop, "2026-05-01 20:30:00");
  });
});

describe("closeRate", () => {
  test("is null when there are no closed leads", () => {
    assert.equal(closeRate(0, 0), null);
    assert.equal(closeRate(1, 3), 0.25);
  });
});

describe("CSV safety", () => {
  test("neutralises spreadsheet formula triggers", () => {
    assert.equal(safeCsvCell("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
    assert.equal(safeCsvCell("+1+1"), "'+1+1");
    assert.equal(safeCsvCell("-2"), "'-2");
    assert.equal(safeCsvCell("@SUM(A1)"), "'@SUM(A1)");
  });

  test("quotes delimiters and line breaks", () => {
    assert.equal(safeCsvCell("a,b"), "\"a,b\"");
    assert.equal(safeCsvCell("line\nbreak"), "\"line\nbreak\"");
    assert.equal(safeCsvCell(null), "");
    assert.equal(safeCsvCell(12), "12");
  });

  test("report export has a BOM and no unguarded formula cells", () => {
    const report: ReportData = {
      range: { from: "2026-05-01", to: "2026-05-02", timezone: "Asia/Tehran" },
      filters: { assignedTo: "all", status: "all" },
      empty: true,
      totals: { leads: 0, active: 0, won: 0, lost: 0, unassigned: 0, reports: 0, closeRate: null },
      funnel: [{ stage: null, count: 0 }],
      outcomes: [],
      series: [],
      members: [{ userId: null, name: "=cmd|' /C calc'!A0", role: null, leads: 0, won: 0, lost: 0, reports: 0, closeRate: null }],
      definitions: {},
    };
    const csv = reportToCsv(report);
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.match(csv, /'=cmd/);
    assert.doesNotMatch(csv, /,=cmd/);
  });
});
