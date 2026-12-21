import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "@e965/xlsx";
import { detailedReportToCsv, detailedReportWorkbookBlob, integratedSampleCsv, integratedSampleWorkbookBlob, safeExcelCell, type DetailedReport } from "@/lib/stage4-excel";
import { defaultSettings, roleLabel, roleRights } from "@/types/crm";

const sampleReport: DetailedReport = {
  mode: "management",
  actorScope: "team",
  range: { from: "2026-05-01", to: "2026-05-30", timezone: "Asia/Tehran", todayJalali: "1405/03/09" },
  filters: { userId: "all", teamId: "all", role: "all", status: "all", activityType: "all" },
  empty: false,
  leads: { total: 10, assigned: 9, unassigned: 1, active: 6, converted: 2, lost: 2, conversionRate: 0.2, closeRate: 0.5 },
  activities: { computedTotal: 14, legacyCallReports: 5, submittedDailyReports: 4, byType: [{ activityType: "call", count: 9 }] },
  followups: { total: 8, scheduled: 3, done: 3, cancelled: 1, overdue: 1 },
  avgFirstFollowup: { valueHours: 4.25, sampleSize: 7, excludedCount: 3, unit: "hour", formula: "AVG(first - created)", reason: null },
  dataQuality: { unassignedLeads: 1, leadsWithoutFollowup: 3, missingSourceLeads: 2 },
  teams: [{ teamId: "t1", name: "=SUM(1,2) تیم", unitName: "فروش", managerName: "+مدیر", leads: 10, active: 6, converted: 2, lost: 2, activities: 14, followupsDone: 3, followupsOverdue: 1, conversionRate: 0.2, closeRate: 0.5 }],
  people: [{ userId: "u1", name: "@attacker", role: "sales_rep", teamName: "تیم اول", leads: 5, active: 3, converted: 1, lost: 1, activitiesCount: 7, submittedDailyReports: 2, followups: { scheduled: 1, overdue: 1, done: 2, cancelled: 0 }, conversionRate: 0.2, closeRate: 0.5 }],
  drilldownLeads: [],
  timeSemantics: {},
  formulas: {},
};

describe("Stage 4 roles and rights", () => {
  test("distinguishes system_admin, general_manager, sales_manager and sales_rep", () => {
    const sys = roleRights("system_admin", defaultSettings);
    const gm = roleRights("general_manager", defaultSettings);
    const mgr = roleRights("sales_manager", defaultSettings);
    const rep = roleRights("sales_rep", defaultSettings);

    assert.equal(sys.manage, true);
    assert.equal(sys.users, true);
    assert.equal(sys.roles, true);

    assert.equal(gm.manage, false);
    assert.equal(gm.users, false);
    assert.equal(gm.reports, true);
    assert.equal(gm.teams, true);

    assert.equal(mgr.reports, true);
    assert.equal(mgr.assign, true);
    assert.equal(mgr.archive, false);

    assert.equal(rep.reports, false);
    assert.equal(rep.personal_reports, true);
    assert.equal(rep.activities, true);
    assert.equal(rep.followups, true);
    assert.equal(roleLabel("system_admin"), "مدیر سیستم");
    assert.equal(roleLabel("general_manager"), "مدیر کل");
  });
});

describe("Stage 4 Excel template and formula safety", () => {
  test("integrated sample XLSX is RTL and preserves leading zeroes as text", async () => {
    const blob = integratedSampleWorkbookBlob();
    const book = XLSX.read(await blob.arrayBuffer(), { type: "array" });
    assert.equal(book.Workbook?.Views?.[0]?.RTL, true);
    assert.deepEqual(book.SheetNames, ["ورود یکپارچه", "راهنما"]);
    const sheet = book.Sheets["ورود یکپارچه"];
    assert.equal(sheet.A2.v, "002001");
    assert.equal(sheet.A2.t, "s");
    assert.equal(sheet.C2.v, "09120002001");
    assert.equal(sheet.C2.t, "s");
    assert.equal(sheet.L2.v, "1405/03/15");
  });

  test("integrated sample CSV starts with UTF-8 BOM and preserves leading zeroes", () => {
    const csv = integratedSampleCsv();
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.match(csv, /002001,.*,09120002001/);
  });

  test("neutralizes spreadsheet formula injection in both CSV and XLSX report exports", async () => {
    assert.equal(safeExcelCell("=1+1"), "'=1+1");
    assert.equal(safeExcelCell("+cmd"), "'+cmd");
    assert.equal(safeExcelCell("-2"), "'-2");
    assert.equal(safeExcelCell("@SUM"), "'@SUM");
    assert.equal(safeExcelCell(42), 42);

    const csv = detailedReportToCsv(sampleReport);
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.match(csv, /'@attacker/);
    assert.match(csv, /'=SUM\(1,2\) تیم/);
    assert.doesNotMatch(csv, /(^|,)@attacker/m);

    const book = XLSX.read(await detailedReportWorkbookBlob(sampleReport).arrayBuffer(), { type: "array" });
    assert.equal(book.Workbook?.Views?.[0]?.RTL, true);
    const people = book.Sheets["عملکرد افراد"];
    const teams = book.Sheets["عملکرد تیم‌ها"];
    assert.equal(people.A2.v, "'@attacker");
    assert.equal(teams.A2.v, "'=SUM(1,2) تیم");
    assert.equal(teams.C2.v, "'+مدیر");
  });
});
