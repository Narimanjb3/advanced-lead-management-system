// Stage 4 integration tests: RBAC/teams/custom roles, safe deactivation & handover,
// individual activities & daily reports, structured follow-ups, personal/management reports,
// and integrated lead+assignee+followup Excel preview/commit.
// DISPOSABLE DATABASE ONLY. Requires migrations 001..010 and SAZACRM_TEST_DB_PASSWORD.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dbPassword = process.env.SAZACRM_TEST_DB_PASSWORD;
if (!dbPassword) throw new Error('Set SAZACRM_TEST_DB_PASSWORD for the disposable test database.');
const dbUser = process.env.SAZACRM_TEST_DB_USER || 'root';
const dbPort = Number(process.env.SAZACRM_TEST_PORT || 3306);
const dbName = process.env.SAZACRM_TEST_DB_NAME || 'crm_check';
if (!/^[a-zA-Z0-9_]{1,48}$/.test(dbName)) throw new Error('SAZACRM_TEST_DB_NAME must be a simple MariaDB identifier.');
const php = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const host = '127.0.0.1:18397';
const origin = `http://${host}`;
const root = resolve('php-backend');
const dir = mkdtempSync(join(tmpdir(), 'crm-stage4-'));
const configPath = join(dir, 'config.php');
writeFileSync(configPath, `<?php\ndeclare(strict_types=1);\nreturn ['host'=>'127.0.0.1','port'=>${dbPort},'database'=>${php(dbName)},'username'=>${php(dbUser)},'password'=>${php(dbPassword)}];\n`);
const env = { ...process.env, SAZACRM_CONFIG_PATH: configPath };

const suffix = randomUUID().slice(0, 6);
const accounts = {
  ceo: { email: 'admin@example.test', password: `Ceo-${randomUUID()}` },
  sysAdmin: { email: `sys-${suffix}@example.test`, name: 'مدیر سیستم آزمون', role: 'system_admin', password: `Sys-${randomUUID()}` },
  gm: { email: `gm-${suffix}@example.test`, name: 'مدیر کل آزمون', role: 'general_manager', password: `Gm-${randomUUID()}` },
  mgrA: { email: `mgra-${suffix}@example.test`, name: 'مدیر تیم الف', role: 'sales_manager', password: `MgrA-${randomUUID()}` },
  mgrB: { email: `mgrb-${suffix}@example.test`, name: 'مدیر تیم ب', role: 'sales_manager', password: `MgrB-${randomUUID()}` },
  repA1: { email: `repa1-${suffix}@example.test`, name: 'کارشناس الف یک', role: 'sales_rep', password: `RepA1-${randomUUID()}` },
  repA2: { email: `repa2-${suffix}@example.test`, name: 'کارشناس الف دو', role: 'sales_rep', password: `RepA2-${randomUUID()}` },
  repB1: { email: `repb1-${suffix}@example.test`, name: 'کارشناس ب یک', role: 'sales_rep', password: `RepB1-${randomUUID()}` },
  dup1: { email: `dup1-${suffix}@example.test`, name: `نام مشترک ${suffix}`, role: 'sales_rep', password: `Dup1-${randomUUID()}` },
  dup2: { email: `dup2-${suffix}@example.test`, name: `نام مشترک ${suffix}`, role: 'sales_rep', password: `Dup2-${randomUUID()}` },
};

let server;
const S = {};
const ids = {};
const uniqueMobile = () => `09${Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('')}`;

function newSession() { return { cookie: '', csrf: '' }; }
async function call(sess, path, { body, method = body === undefined ? 'GET' : 'POST', status = 200, headers = {} } = {}) {
  const response = await fetch(`${origin}/api/${path}`, {
    method,
    headers: { origin, cookie: sess.cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': sess.csrf, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  assert.equal(response.status, status, `${method} /api/${path} -> ${response.status} expected ${status}: ${text.slice(0, 1000)}`);
  if (path === 'auth/login' && response.status === 200) {
    sess.cookie = response.headers.getSetCookie().map((i) => i.split(';')[0]).join('; ');
    sess.csrf = sess.cookie.match(/crm_csrf=(\w+)/)?.[1] ?? '';
  }
  return { status: response.status, data, text };
}
const login = async (acc, status = 200) => { const s = newSession(); await call(s, 'auth/login', { body: { email: acc.email, password: acc.password }, status }); return s; };

before(async () => {
  execFileSync('php', [join(root, 'bin/admin.php'), accounts.ceo.email], { env, input: accounts.ceo.password });
  server = spawn('php', ['-S', host, join(root, 'public/index.php')], { env });
  let serverLogBuffer = '';
  server.stderr.setEncoding('utf8');
  server.stderr.on('data', (chunk) => {
    serverLogBuffer += chunk;
    const lines = serverLogBuffer.split(/\r?\n/);
    serverLogBuffer = lines.pop() ?? '';
    for (const line of lines) if (/PHP (?:Warning|Fatal|Parse error)|PDOException|TEST PDO|CRM private configuration/.test(line)) console.error(line);
  });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(server.exitCode, null);
});
after(() => server?.kill());

test('1. RBAC: 4 primary roles, teams, and custom role creation & enforcement', async () => {
  S.ceo = await login(accounts.ceo);
  for (const key of ['sysAdmin', 'gm', 'mgrA', 'mgrB', 'repA1', 'repA2', 'repB1', 'dup1', 'dup2']) {
    const a = accounts[key];
    await call(S.ceo, 'users', { body: { email: a.email, name: a.name, role: a.role, status: 'active', password: a.password } });
  }
  const allUsers = (await call(S.ceo, 'users')).data.data;
  for (const key of Object.keys(accounts)) {
    if (key === 'ceo') continue;
    ids[key] = allUsers.find((u) => u.email === accounts[key].email)?.id;
    assert.ok(ids[key], `user id for ${key}`);
  }

  S.sysAdmin = await login(accounts.sysAdmin);
  S.gm = await login(accounts.gm);
  const sysAdminRecord = (await call(S.sysAdmin, 'users')).data.data.find((user) => user.id === ids.sysAdmin);
  assert.equal(sysAdminRecord.role, 'system_admin');
  assert.equal(sysAdminRecord.roleScope, null);
  const effectiveRepAccess = (await call(S.sysAdmin, `users/${ids.repA1}/effective-access`)).data.data;
  assert.equal(effectiveRepAccess.user.id, ids.repA1);
  assert.equal(effectiveRepAccess.scope.effective, 'self');
  assert.equal(effectiveRepAccess.permissions.edit.granted, true);
  assert.equal(effectiveRepAccess.permissions.assign.granted, false);
  assert.equal(effectiveRepAccess.leadAccessPolicy, 'direct_assignment_only');
  await call(S.gm, `users/${ids.repA1}/effective-access`, { status: 403 });

  // system_admin can manage teams & custom roles; general_manager can view reports & manage teams, NOT create users/roles
  const teamA = await call(S.sysAdmin, 'teams', { body: { name: `تیم الف ${suffix}`, unitName: 'فروش غرب', managerUserId: ids.mgrA } });
  const teamB = await call(S.sysAdmin, 'teams', { body: { name: `تیم ب ${suffix}`, unitName: 'فروش شرق', managerUserId: ids.mgrB } });
  ids.teamA = teamA.data.data.id;
  ids.teamB = teamB.data.data.id;
  await call(S.sysAdmin, 'teams', { method: 'PATCH', body: { id: ids.teamA, name: `تیم الف ویرایش ${suffix}`, unitName: 'فروش غرب', managerUserId: ids.mgrA, status: 'active' } });
  assert.equal((await call(S.sysAdmin, 'teams')).data.data.find((team) => team.id === ids.teamA)?.name, `تیم الف ویرایش ${suffix}`);

  // Assign members to teams with manager hierarchy
  for (const [k, teamId, managerId] of [
    ['mgrA', ids.teamA, ids.gm],
    ['repA1', ids.teamA, ids.mgrA],
    ['repA2', ids.teamA, ids.mgrA],
    ['mgrB', ids.teamB, ids.gm],
    ['repB1', ids.teamB, ids.mgrB],
  ]) {
    const a = accounts[k];
    await call(S.sysAdmin, 'users', { method: 'PATCH', body: { id: ids[k], email: a.email, name: a.name, role: a.role, status: 'active', teamId, managerId, reason: 'انتساب تیمی آزمون' } });
  }

  // general_manager cannot create users or custom roles (403)
  await call(S.gm, 'users', { body: { email: `x-${suffix}@example.test`, name: 'غیرمجاز', role: 'sales_rep', status: 'active' }, status: 403 });
  await call(S.gm, 'roles', { body: { roleKey: `custom_no_${suffix}`, label: 'غیرمجاز', dataScope: 'self', permissions: {} }, status: 403 });

  // system_admin creates a custom role (read-only org auditor)
  const customKey = `custom_aud_${suffix}`;
  await call(S.sysAdmin, 'roles', {
    body: {
      roleKey: customKey,
      label: 'بازرس گزارش',
      dataScope: 'all',
      permissions: { reports: true, personal_reports: true, audit: true, create: false, assign: false, manage: false, activities: false, followups: false },
    },
  });
  await call(S.gm, 'roles', { method: 'PATCH', body: { roleKey: customKey, label: 'ویرایش غیرمجاز', dataScope: 'self', permissions: {} }, status: 403 });
  await call(S.sysAdmin, 'roles', { method: 'PATCH', body: { roleKey: customKey, label: 'بازرس گزارش روزانه', dataScope: 'all', permissions: { reports: true, personal_reports: true, audit: true } } });
  assert.equal((await call(S.sysAdmin, 'roles')).data.data.find((role) => role.roleKey === customKey)?.label, 'بازرس گزارش روزانه');
  const auditor = { email: `aud-${suffix}@example.test`, name: 'بازرس آزمون', password: `Aud-${randomUUID()}` };
  await call(S.sysAdmin, 'users', { body: { email: auditor.email, name: auditor.name, role: customKey, status: 'active', password: auditor.password } });
  ids.auditor = (await call(S.sysAdmin, 'users')).data.data.find((user) => user.email === auditor.email)?.id;
  assert.ok(ids.auditor, 'custom-role user must be present before role retirement');
  S.auditor = await login(auditor);
  await call(S.auditor, 'reports/management');
  await call(S.auditor, 'access-audit');
  await call(S.auditor, 'leads', { body: { fullName: 'ایجاد غیرمجاز توسط بازرس' }, status: 403 });
  await call(S.auditor, 'leads/batch', { body: { action: 'add_note', ids: [randomUUID()], note: 'نباید ثبت شود' }, status: 403 });

  const replacementKey = `custom_min_${suffix}`;
  await call(S.sysAdmin, 'roles', { body: { roleKey: replacementKey, label: 'گزارش فردی', dataScope: 'self', permissions: { personal_reports: true } } });
  await call(S.sysAdmin, `roles/${customKey}/retire`, { method: 'POST', body: { replacementRoleKey: 'system_admin', reason: 'نقش جایگزین بیش از حد مجاز' }, status: 409 });
  const retired = (await call(S.sysAdmin, `roles/${customKey}/retire`, { method: 'POST', body: { replacementRoleKey: replacementKey, reason: 'ادغام نقش بازرس گزارش' } })).data;
  assert.equal(retired.data.movedMembers, 1);
  assert.equal(retired.data.sessionsRevoked, 1);
  await call(S.auditor, 'reports/personal', { status: 401 });
  assert.ok(!(await call(S.sysAdmin, 'roles')).data.data.some((role) => role.roleKey === customKey));
  const auditorAfterRetire = (await call(S.sysAdmin, 'users')).data.data.find((user) => user.id === ids.auditor);
  assert.equal(auditorAfterRetire.role, replacementKey);
  S.auditor = await login(auditor);
  await call(S.auditor, 'reports/personal');
  await call(S.auditor, 'reports/management', { status: 403 });
});

test('2. Team isolation: Manager A cannot see, edit, assign or report on Team B', async () => {
  S.mgrA = await login(accounts.mgrA);
  S.mgrB = await login(accounts.mgrB);
  S.repA1 = await login(accounts.repA1);
  S.repB1 = await login(accounts.repB1);

  await call(S.mgrA, 'teams', { method: 'PATCH', body: { id: ids.teamA, name: `تیم غیرمجاز ${suffix}`, unitName: 'فروش غرب', managerUserId: ids.mgrA, status: 'active' }, status: 403 });

  const leadA = await call(S.mgrA, 'leads', { body: { fullName: 'سرنخ تیم الف', mobilePhone: uniqueMobile(), assignedTo: ids.repA1, leadSource: 'وب‌سایت', contactStage: 'تماس اولیه' } });
  const leadB = await call(S.mgrB, 'leads', { body: { fullName: 'سرنخ تیم ب', mobilePhone: uniqueMobile(), assignedTo: ids.repB1, leadSource: 'معرفی', contactStage: 'تماس اولیه' } });
  ids.leadA = leadA.data.data.id;
  ids.leadB = leadB.data.data.id;

  const richLead = (await call(S.mgrA, 'leads', { body: { fullName: 'فیلتر پیشرفته آزمون', mobilePhone: uniqueMobile(), assignedTo: ids.repA1, neededProduct: 'پروفیل آلومینیوم', projectAddress: 'تهران، خیابان نمونه', position: 'مدیر خرید', companyAddress: 'تهران، منطقه نمونه', projectStage: 'در حال ساخت', projectUsage: 'تجاری', floorsCount: '۱۲', unitsCount: '۴۸', areaSqm: '۳۲۰۰', paymentTerms: 'مرحله‌ای', description: 'شرح فیلتر آزمون', nextAction: 'ارسال پیش‌فاکتور' } })).data.data;
  ids.richLead = richLead.id;
  const advancedFilter = encodeURIComponent(JSON.stringify({ join: 'and', groups: [{ join: 'and', rules: [
    { field: 'neededProduct', operator: 'contains', value: 'آلومینیوم' },
    { field: 'projectAddress', operator: 'contains', value: 'تهران' },
    { field: 'projectStage', operator: 'eq', value: 'در حال ساخت' },
    { field: 'position', operator: 'contains', value: 'خرید' },
    { field: 'floorsCount', operator: 'eq', value: '۱۲' },
  ] }] }));
  const filtered = (await call(S.repA1, `leads?filter=${advancedFilter}`)).data;
  assert.ok(filtered.data.some((lead) => lead.id === richLead.id), 'advanced product/address filters must execute on the scoped server query');
  const badFilter = encodeURIComponent(JSON.stringify({ join: 'and', groups: [{ join: 'and', rules: [{ field: 'fullName', operator: 'drop_table', value: 'x' }] }] }));
  await call(S.repA1, `leads?filter=${badFilter}`, { status: 400 });

  // The established /leads/batch path must expose the audited bulk workflow;
  // a retry with the same request key must not create a second note.
  const noteRequestId = randomUUID();
  const noteResult = await call(S.ceo, 'leads/batch', { body: { requestId: noteRequestId, action: 'add_note', ids: [ids.leadA], note: 'یادداشت گروهی آزمون' } });
  assert.equal(noteResult.data.succeeded, 1);
  assert.match(noteResult.data.message, /1 موفق، 0 ناموفق/);
  const noteReplay = await call(S.ceo, 'leads/batch', { body: { requestId: noteRequestId, action: 'add_note', ids: [ids.leadA], note: 'یادداشت گروهی آزمون' } });
  assert.equal(noteReplay.data.replay, true);
  assert.equal((await call(S.ceo, `leads/${ids.leadA}/comments`)).data.data.filter((item) => item.body === 'یادداشت گروهی آزمون').length, 1);

  // Manager A cannot read Team B lead (404) or assign to Team B rep (403)
  await call(S.mgrA, `leads/${ids.leadB}`, { status: 404 });
  await call(S.mgrA, 'leads', { body: { fullName: 'تخصیص فراتر از تیم', assignedTo: ids.repB1 }, status: 403 });
  await call(S.mgrA, `reports/management?teamId=${ids.teamB}`, { status: 403 });
  await call(S.mgrA, `reports/management?userId=${ids.repB1}`, { status: 403 });

  // Manager A only sees Team A members in /api/users
  const teamEvents = (await call(S.mgrA, 'activity?kind=lead.create')).data.data;
  assert.ok(!teamEvents.some((row) => row.leadId === ids.leadA));
  assert.ok(!teamEvents.some((row) => row.leadId === ids.leadB));
  await call(S.mgrA, `leads/${ids.leadA}`, { status: 404 });
  await call(S.mgrA, `leads/${ids.leadA}`, { method: 'PUT', body: {}, status: 404 });
  await call(S.repA1, `leads/${ids.leadA}`);
  await call(S.repB1, `leads/${ids.leadA}`, { status: 404 });
  const managerIds = (await call(S.mgrA, 'leads?select=ids')).data.ids;
  assert.ok(!managerIds.includes(ids.leadA));
  const repIds = (await call(S.repA1, 'leads?select=ids')).data.ids;
  assert.ok(repIds.includes(ids.leadA));
  assert.ok(!repIds.includes(ids.leadB));
  const ownLead = (await call(S.mgrA, 'leads', { body: { fullName: 'Manager own lead', assignedTo: ids.mgrA } })).data.data;
  await call(S.mgrA, `leads/${ownLead.id}`);
  await call(S.repA1, `leads/${ownLead.id}`, { status: 404 });
  const transferred = (await call(S.mgrA, `leads/${ownLead.id}`, { method: 'PUT', body: { version: ownLead.updatedAt, assignedTo: ids.repA1 } })).data.data;
  assert.equal(transferred.assignedTo, ids.repA1);
  await call(S.mgrA, `leads/${ownLead.id}`, { status: 404 });
  await call(S.repA1, `leads/${ownLead.id}`);
  const mgrAUsers = (await call(S.mgrA, 'users')).data.data;
  assert.ok(mgrAUsers.some((u) => u.id === ids.repA1));
  assert.ok(!mgrAUsers.some((u) => u.id === ids.repB1), 'Team A manager must not see Team B rep');

  // general_manager has org-wide scope and sees both leads
  await call(S.gm, `leads/${ids.leadA}`);
  await call(S.gm, `leads/${ids.leadB}`);
});

test('3. Individual activities with edit history + daily reports separated from computed stats', async () => {
  const act = await call(S.repA1, 'activities', {
    body: { leadId: ids.leadA, activityType: 'call', title: 'تماس معرفی اولیه', outcome: 'پاسخ داد و مذاکره شد', notes: 'علاقه‌مند به پیش‌فاکتور', nextFollowupDate: '1405/03/10' },
  });
  ids.act1 = act.data.data.id;

  // Edit activity and verify edit history is preserved
  await call(S.repA1, `activities/${ids.act1}`, { method: 'PATCH', body: { outcome: 'جلسه هماهنگ شد', reason: 'اصلاح نتیجه پس از تماس مجدد' } });
  const list = (await call(S.repA1, `activities?leadId=${ids.leadA}`)).data.data;
  assert.equal(list.length, 1);
  assert.equal(list[0].editHistory.length, 1);
  assert.equal(list[0].editHistory[0].previous.outcome, 'پاسخ داد و مذاکره شد');

  // repB1 cannot see repA1's activities
  await call(S.repB1, `activities?userId=${ids.repA1}`, { status: 403 });

  // Submit personal daily report and confirm separation from computed stats
  await call(S.repA1, 'daily-reports', { body: { summary: 'پیگیری تماس‌های صبح و آماده‌سازی پیش‌فاکتور پروژه غرب.', highlights: 'هماهنگی جلسه حضوری', blockers: 'نیاز به تایید لیست قیمت' } });
  const dr = (await call(S.repA1, 'daily-reports')).data;
  assert.equal(dr.submittedReports.length, 1);
  assert.ok(dr.computedActivityStats.totalActivities >= 1);
  assert.ok(dr.distinctionNote.includes('submittedReports'));

  // Manager A sees repA1's daily report; Manager B is denied (403)
  const mgrDr = (await call(S.mgrA, `daily-reports?userId=${ids.repA1}`)).data;
  assert.equal(mgrDr.submittedReports.length, 1);
  await call(S.mgrB, `daily-reports?userId=${ids.repA1}`, { status: 403 });
});

test('4. Follow-up workflow: overdue detection, duplicate prevention, completion, cancel, reassign with history', async () => {
  // Invalid Jalali date rejected
  await call(S.repA1, 'followups', { body: { leadId: ids.leadA, title: 'تاریخ بد', dueDate: '1405/13/40' }, status: 400 });
  await call(S.repA1, 'followups', { body: { leadId: ids.leadA, title: 'روش نامعتبر', dueDate: '1406/05/14', contactMethod: 'sms' }, status: 400 });

  // Create an overdue phone follow-up (past Jalali date 1400/01/01)
  const overdueFup = await call(S.repA1, 'followups', { body: { leadId: ids.leadA, title: 'پیگیری معوق آزمون', followupType: 'call', contactMethod: 'phone', priority: 'فوری', dueDate: '1400/01/01' } });
  ids.fupOverdue = overdueFup.data.data.id;
  assert.equal(overdueFup.data.data.contactMethod, 'phone');

  // Duplicate follow-up rejected with 409
  await call(S.repA1, 'followups', { body: { leadId: ids.leadA, title: 'پیگیری معوق آزمون', followupType: 'call', contactMethod: 'phone', priority: 'فوری', dueDate: '1400/01/01' }, status: 409 });

  // Historical rows can keep an unknown/null method; new in-person follow-ups remain filterable.
  const legacyFup = await call(S.repA1, 'followups', { body: { leadId: ids.leadA, title: 'پیگیری قدیمی بدون روش', dueDate: '1400/01/03' } });
  ids.fupLegacy = legacyFup.data.data.id;
  assert.equal(legacyFup.data.data.contactMethod, null);
  const inPersonFup = await call(S.repA1, 'followups', { body: { leadId: ids.leadA, title: 'پیگیری حضوری آزمون', followupType: 'visit', contactMethod: 'in_person', dueDate: '1400/01/02' } });
  ids.fupInPerson = inPersonFup.data.data.id;
  assert.equal(inPersonFup.data.data.contactMethod, 'in_person');

  // Verify overdue bucket & effectiveStatus
  const overdueList = (await call(S.repA1, 'followups?bucket=overdue')).data;
  assert.ok(overdueList.data.some((f) => f.id === ids.fupOverdue && f.effectiveStatus === 'overdue' && f.isOverdue === true));
  assert.ok(overdueList.counts.overdue >= 1);
  const legacyList = (await call(S.repA1, 'followups?method=unknown')).data;
  assert.ok(legacyList.data.some((f) => f.id === ids.fupLegacy && f.contactMethod === null));
  const inPersonList = (await call(S.repA1, 'followups?method=in_person&dueFrom=1400%2F01%2F02&dueTo=1400%2F01%2F02')).data;
  assert.ok(inPersonList.data.some((f) => f.id === ids.fupInPerson));
  const titleList = (await call(S.repA1, 'followups?q='+encodeURIComponent('پیگیری حضوری آزمون')+'&sort=priority')).data;
  assert.ok(titleList.data.some((f) => f.id === ids.fupInPerson));
  const priorityList = (await call(S.repA1, 'followups?priority='+encodeURIComponent('فوری'))).data;
  assert.ok(priorityList.data.some((f) => f.id === ids.fupOverdue));
  await call(S.repA1, 'followups?sort=invalid', { status: 400 });
  await call(S.repA1, 'followups?dueFrom=1400%2F02%2F01&dueTo=1400%2F01%2F01', { status: 400 });
  const searchedList = (await call(S.repA1, 'followups?q=%D8%B3%D8%B1%D9%86%D8%AE')).data;
  assert.ok(searchedList.data.some((f) => f.leadId === ids.leadA));
  await call(S.repB1, `followups?leadId=${ids.leadA}`, { status: 404 });

  // Reassign without reason fails (400); with reason by Manager A succeeds and records history
  await call(S.sysAdmin, `followups/${ids.fupOverdue}`, { method: 'PATCH', body: { ownerId: ids.repA2 }, status: 400 });
  await call(S.sysAdmin, `followups/${ids.fupOverdue}`, { method: 'PATCH', body: { ownerId: ids.repA2, reason: 'توزیع بار کاری تیم الف' } });
  const hist = (await call(S.sysAdmin, `followups/${ids.fupOverdue}/history`)).data.data;
  assert.ok(hist.some((h) => h.eventType === 'reassign' && h.reason === 'توزیع بار کاری تیم الف'));

  // Complete follow-up with outcome + chained next follow-up
  const doneRes = await call(S.sysAdmin, `followups/${ids.fupOverdue}`, {
    method: 'PATCH',
    body: { status: 'done', outcome: 'پیش‌فاکتور ارسال شد', resultMethod: 'in_person', nextAction: 'تماس تایید پیش‌فاکتور', nextDueDate: '1406/05/15' },
  });
  assert.ok(doneRes.data.data.nextFollowupId, 'chained next follow-up must be created');
  assert.equal(doneRes.data.data.resultMethod, 'in_person');
  const doneHistory = (await call(S.sysAdmin, `followups/${ids.fupOverdue}/history`)).data.data;
  assert.ok(doneHistory.some((h) => h.toContactMethod === 'phone' && h.toResultMethod === 'in_person'));

  const filterFollowup = await call(S.sysAdmin, 'followups', { body: { leadId: ids.richLead, ownerId: ids.repA1, title: 'فیلتر آخرین پیگیری آزمون', followupType: 'call', contactMethod: 'phone', dueDate: '1406/05/16' } });
  await call(S.sysAdmin, `followups/${filterFollowup.data.data.id}`, { method: 'PATCH', body: { status: 'done', outcome: 'Arena بررسی شد', resultMethod: 'phone' } });
  const lastFollowupFilter = encodeURIComponent(JSON.stringify({ join: 'and', groups: [{ join: 'and', rules: [
    { field: 'lastFollowupMethod', operator: 'eq', value: 'phone' },
    { field: 'lastFollowupOutcome', operator: 'contains', value: 'Arena بررسی' },
  ] }] }));
  const lastFollowupMatches = (await call(S.repA1, `leads?filter=${lastFollowupFilter}`)).data;
  assert.ok(lastFollowupMatches.data.some((lead) => lead.id === ids.richLead), 'last follow-up method/outcome filters must use the newest follow-up on a scoped server query');

  // Cancel the chained follow-up with reason
  await call(S.sysAdmin, `followups/${doneRes.data.data.nextFollowupId}`, { method: 'PATCH', body: { status: 'cancelled' }, status: 400 });
  await call(S.sysAdmin, `followups/${doneRes.data.data.nextFollowupId}`, { method: 'PATCH', body: { status: 'cancelled', cancelReason: 'درخواست تعویق از طرف کارفرما' } });
});

test('5. Personal & Management reports: real formulas, avgFirstFollowup with data and without data', async () => {
  // repA1 can access own personal report, denied for repB1
  const personal = (await call(S.repA1, 'reports/personal')).data;
  assert.equal(personal.mode, 'personal');
  assert.ok(personal.leads.total >= 1);
  assert.ok(personal.activities.computedTotal >= 1);
  assert.ok(personal.activities.submittedDailyReports >= 1);
  assert.equal(typeof personal.avgFirstFollowup.valueHours, 'number');
  assert.ok(personal.avgFirstFollowup.sampleSize >= 1);
  await call(S.repA1, `reports/personal?userId=${ids.repB1}`, { status: 403 });

  // Team B has leadB with NO follow-ups yet -> avgFirstFollowup must be null + clear reason (never fabricated!)
  const mgrBReport = (await call(S.mgrB, 'reports/management')).data;
  assert.equal(mgrBReport.avgFirstFollowup.valueHours, null);
  assert.equal(mgrBReport.avgFirstFollowup.sampleSize, 0);
  assert.ok(mgrBReport.avgFirstFollowup.reason.length > 5);

  // general_manager gets per-team breakdown with both teams
  const gmReport = (await call(S.gm, 'reports/management')).data;
  assert.ok(gmReport.teams.some((t) => t.teamId === ids.teamA));
  assert.ok(gmReport.teams.some((t) => t.teamId === ids.teamB));
  assert.ok(gmReport.formulas.conversionRate.formula.includes('converted'));
});

test('6. Safe deactivation & handover of leads + scheduled follow-ups + session revocation + audit', async () => {
  // Create a scheduled follow-up owned by repA1 so handover transfers both lead and follow-up
  const openFup = await call(S.sysAdmin, 'followups', { body: { leadId: ids.leadA, ownerId: ids.repA1, title: 'پیگیری باز برای انتقال', dueDate: '1406/08/20' } });
  ids.fupHandover = openFup.data.data.id;

  // Deactivating without transferTo when user has active leads returns 409
  await call(S.sysAdmin, `users/${ids.repA1}/deactivate`, { body: {}, status: 409 });

  // Deactivate with transferTo: repA2
  const res = await call(S.sysAdmin, `users/${ids.repA1}/deactivate`, {
    body: { transferTo: ids.repA2, reason: 'پایان همکاری و تحویل کامل پرونده‌ها' },
  });
  assert.ok(res.data.transferredLeads >= 1);
  assert.ok(res.data.transferredFollowups >= 1);

  // repA1 session must be revoked immediately (401)
  await call(S.repA1, 'auth/me', { status: 401 });

  // Lead A is now owned by repA2
  const afterLead = (await call(S.sysAdmin, `leads/${ids.leadA}`)).data.data;
  assert.equal(afterLead.assignedTo, ids.repA2);

  // Access audit logged the deactivation & handover
  const audit = (await call(S.sysAdmin, `users/${ids.repA1}/audit`)).data.data;
  assert.ok(audit.some((e) => e.eventType === 'user.deactivate_handover'));
});

test('7. Integrated Excel: preview, reportImpact, ambiguous assignee, cross-team denial, leading zeroes, and follow-up deduplication', async () => {
  const code = `00${Math.floor(100000 + Math.random() * 899999)}`;
  const phone = uniqueMobile();
  const rows = [
    // Valid combined row: leading-zero code & phone, stable assignee email, Jalali follow-up
    {
      row: 2,
      fields: { trackingCode: code, fullName: 'مشتری اکسل یکپارچه', mobilePhone: phone, companyName: 'شرکت اکسل', leadSource: 'نمایشگاه' },
      assigneeEmail: accounts.mgrA.email,
      followup: { title: 'تماس اول اکسل', followupType: 'call', priority: 'بالا', dueDate: '1406/04/12' },
    },
    // Ambiguous assignee name (dup1 and dup2 share the same name) -> must go to needs_review!
    {
      row: 3,
      fields: { trackingCode: `00${Math.floor(100000 + Math.random() * 899999)}`, fullName: 'مبهم مسئول', mobilePhone: uniqueMobile() },
      assigneeName: accounts.dup1.name,
    },
    // Unauthorized cross-team assignment by mgrA to repB1 -> invalid
    {
      row: 4,
      fields: { trackingCode: `00${Math.floor(100000 + Math.random() * 899999)}`, fullName: 'تخصیص تیم دیگر', mobilePhone: uniqueMobile() },
      assigneeEmail: accounts.repB1.email,
    },
    // Invalid Jalali date -> invalid
    {
      row: 5,
      fields: { fullName: 'تاریخ نامعتبر', nextActionDate: '1405/14/99' },
    },
  ];

  // Preview as Manager A
  const preview = (await call(S.mgrA, 'excel/preview', { body: { mode: 'upsert', rowScope: 'combined', emptyPolicy: 'ignore_empty', rows } })).data;
  assert.equal(preview.summary.leadsCreated, 1);
  assert.equal(preview.summary.followupsCreated, 1);
  assert.equal(preview.summary.needsReview, 1);
  assert.equal(preview.summary.invalid, 2);
  assert.ok(preview.reportImpact.affectedReports.length >= 2);
  assert.equal(preview.reportImpact.preservesExistingHistory, true);

  // Destructive overwrite_empty without confirmDestructive rejected (409)
  await call(S.mgrA, 'excel/commit', { body: { mode: 'upsert', rowScope: 'combined', emptyPolicy: 'overwrite_empty', rows: [rows[0]] }, status: 409 });

  // Commit with requestId
  const reqKey = randomUUID();
  const commit1 = (await call(S.mgrA, 'excel/commit', { body: { requestId: reqKey, filename: 'stage4-test.xlsx', mode: 'upsert', rowScope: 'combined', rows: [rows[0]] } })).data;
  assert.equal(commit1.summary.leadsCreated, 1);
  assert.equal(commit1.summary.followupsCreated, 1);
  assert.equal(commit1.summary.followupsDeduped, 0);

  // Verify leading-zero tracking code & mobile phone preserved in DB
  const savedLead = (await call(S.mgrA, `leads/${commit1.rows[0].leadId}`)).data.data;
  assert.equal(savedLead.trackingCode, code, 'leading zeroes in trackingCode must be preserved');
  assert.equal(savedLead.mobilePhone, phone, 'leading zero in mobilePhone must be preserved');

  // Replay with same requestId -> replay: true (idempotent!)
  const replay = (await call(S.mgrA, 'excel/commit', { body: { requestId: reqKey, filename: 'stage4-test.xlsx', mode: 'upsert', rowScope: 'combined', rows: [rows[0]] } })).data;
  assert.equal(replay.replay, true);

  // Re-upload SAME file with a NEW requestId -> follow-up MUST be deduplicated (followupsDeduped: 1, followupsCreated: 0)!
  const commit2 = (await call(S.mgrA, 'excel/commit', { body: { requestId: randomUUID(), filename: 'stage4-test-reupload.xlsx', mode: 'upsert', rowScope: 'combined', rows: [rows[0]] } })).data;
  assert.equal(commit2.summary.leadsCreated, 0);
  assert.equal(commit2.summary.followupsCreated, 0);
  assert.equal(commit2.summary.followupsDeduped, 1, 're-uploading same Excel must deduplicate follow-up');

  // Batches log recorded
  const batches = (await call(S.mgrA, 'excel/batches')).data.data;
  assert.ok(batches.some((b) => b.filename === 'stage4-test.xlsx'));

  // Legacy import requests are also safely replayable by their per-batch key.
  const legacyRequestId = randomUUID();
  const legacyCode = `00${Math.floor(100000 + Math.random() * 899999)}`;
  const legacyBody = {
    mode: 'import', filename: 'stage4-legacy-retry.csv', requestId: legacyRequestId,
    rows: [{ row: 2, fields: { trackingCode: legacyCode, fullName: 'ورود دسته‌ای قابل بازیابی', mobilePhone: uniqueMobile() } }],
  };
  const legacyCommit = (await call(S.mgrA, 'leads/import', { body: legacyBody })).data;
  assert.equal(legacyCommit.stats.inserted, 1);
  const legacyReplay = (await call(S.mgrA, 'leads/import', { body: legacyBody })).data;
  assert.equal(legacyReplay.replay, true);
  assert.equal(legacyReplay.stats.inserted, 1);
  await call(S.mgrB, 'leads/import', { body: legacyBody, status: 409 });
});

test('8. Organization chart and phone-SMS queue: scope, consent, phone guards, template rights, and manual handoff', async () => {
  S.repA2 = await login(accounts.repA2);

  const chart = (await call(S.mgrA, 'org-chart')).data.data;
  assert.ok(chart.some((member) => member.id === ids.repA2));
  await call(S.repA2, 'org-chart', { status: 403 });
  await call(S.mgrA, `org-chart/users/${ids.repB1}`, {
    method: 'PATCH', body: { managerId: ids.mgrB, teamId: ids.teamB }, status: 404,
  });
  await call(S.mgrA, `org-chart/users/${ids.repA2}`, {
    method: 'PATCH', body: { managerId: ids.mgrB, teamId: ids.teamA }, status: 403,
  });
  await call(S.sysAdmin, `org-chart/users/${ids.mgrA}`, {
    method: 'PATCH', body: { managerId: ids.repA2, teamId: ids.teamA }, status: 409,
  });

  const templateId = randomUUID();
  const template = { requestId: templateId, title: `قالب کمپین ${suffix}`, body: 'سلام {{name}} از {{company}}', active: true };
  await call(S.mgrA, 'sms/templates', { body: template });
  await call(S.repA2, 'sms/templates', { body: { ...template, requestId: randomUUID(), title: 'قالب غیرمجاز' }, status: 403 });
  await call(S.repA2, 'sms/templates', { method: 'PATCH', body: { id: templateId, title: template.title, body: template.body, active: false }, status: 403 });
  const copyRequestId = randomUUID();
  const copied = (await call(S.mgrA, `sms/templates/${templateId}/duplicate`, { body: { requestId: copyRequestId } })).data;
  assert.ok(copied.data.id && copied.data.id !== templateId);
  assert.equal((await call(S.mgrA, `sms/templates/${templateId}/duplicate`, { body: { requestId: copyRequestId } })).data.replay, true);
  const copiedTemplate = (await call(S.mgrA, 'sms/templates')).data.data.find((item) => item.id === copied.data.id);
  assert.equal(copiedTemplate.title, `${template.title} (کپی)`);
  assert.equal(Number(copiedTemplate.active), 0, 'copies start inactive');
  assert.equal(copiedTemplate.body, template.body);
  await call(S.repA2, `sms/templates/${copied.data.id}`, { method: 'DELETE', body: {}, status: 403 });
  await call(S.mgrA, `sms/templates/${copied.data.id}`, { method: 'DELETE', body: {} });
  assert.ok(!(await call(S.mgrA, 'sms/templates')).data.data.some((item) => item.id === copied.data.id));

  const invalidPhoneLead = (await call(S.mgrA, 'leads', { body: { fullName: 'Lead without phone', assignedTo: ids.repA2 } })).data.data;
  await call(S.repA2, `sms/preferences/${invalidPhoneLead.id}`, { method: 'PATCH', body: { documented: true, status: 'granted', source: 'written' } });
  const unknownConsentLead = (await call(S.mgrA, 'leads', { body: { fullName: 'Lead without consent', mobilePhone: uniqueMobile(), assignedTo: ids.repA2 } })).data.data;
  const guardQueueId = randomUUID();
  const guardQueue = (await call(S.repA2, 'sms/campaigns', {
    body: { requestId: guardQueueId, title: 'Guarded queue', templateId, leadIds: [invalidPhoneLead.id, unknownConsentLead.id] },
  })).data;
  assert.equal(guardQueue.data.pending, 0);
  assert.equal(guardQueue.data.skipped, 2);
  const guardDetail = (await call(S.repA2, `sms/campaigns/${guardQueueId}`)).data.data;
  assert.deepEqual(guardDetail.recipients.map((recipient) => recipient.skipReason).sort(), ['consent_unknown', 'invalid_phone']);
  const validLead = (await call(S.mgrA, 'leads', { body: { fullName: 'مخاطب رضایت‌داده', mobilePhone: uniqueMobile(), companyName: 'شرکت آزمون', assignedTo: ids.repA2 } })).data.data;
  await call(S.repA2, `sms/preferences/${validLead.id}`, { method: 'PATCH', body: { documented: true, status: 'granted', source: 'phone' } });
  const campaignId = randomUUID();
  const created = (await call(S.repA2, 'sms/campaigns', {
    body: { requestId: campaignId, title: 'آزمون پیام دستی', templateId, leadIds: [validLead.id] },
  })).data;
  assert.equal(created.data.pending, 1);
  assert.equal(created.manualPhoneHandoff, true);
  const replay = (await call(S.repA2, 'sms/campaigns', {
    body: { requestId: campaignId, title: 'آزمون پیام دستی', templateId, leadIds: [validLead.id] },
  })).data;
  assert.equal(replay.replay, true);

  const recipient = (await call(S.repA2, `sms/campaigns/${campaignId}`)).data.data.recipients[0];
  const draft = (await call(S.repA2, `sms/campaigns/${campaignId}/recipients/${recipient.recipientId}/draft`)).data;
  assert.equal(draft.manualPhoneHandoff, true);
  assert.equal(draft.deliveryVerified, false);
  assert.equal(draft.data.message, 'سلام مخاطب رضایت‌داده از شرکت آزمون');
  await call(S.repA2, `sms/campaigns/${campaignId}/recipients/${recipient.recipientId}`, {
    method: 'PATCH', body: { status: 'sent_reported' }, status: 400,
  });
  const reported = (await call(S.repA2, `sms/campaigns/${campaignId}/recipients/${recipient.recipientId}`, {
    method: 'PATCH', body: { status: 'sent_reported', confirmedByOperator: true },
  })).data;
  assert.equal(reported.deliveryVerified, false);

  const controllableLead = (await call(S.mgrA, 'leads', { body: { fullName: 'مخاطب صف قابل کنترل', mobilePhone: uniqueMobile(), assignedTo: ids.repA2 } })).data.data;
  await call(S.repA2, `sms/preferences/${controllableLead.id}`, { method: 'PATCH', body: { documented: true, status: 'granted', source: 'in_person' } });
  const controllableId = randomUUID();
  await call(S.repA2, 'sms/campaigns', { body: { requestId: controllableId, title: 'صف قابل توقف', templateId, leadIds: [controllableLead.id] } });
  await call(S.repA2, `sms/campaigns/${controllableId}`, { method: 'PATCH', body: { action: 'pause' } });
  await call(S.repA2, `sms/campaigns/${controllableId}`, { method: 'PATCH', body: { action: 'resume' } });
  await call(S.repA2, `sms/campaigns/${controllableId}`, { method: 'PATCH', body: { action: 'cancel' } });

  await call(S.repB1, `sms/preferences/${validLead.id}`, { status: 404 });
  await call(S.repB1, `sms/campaigns/${campaignId}`, { status: 404 });
  await call(S.repB1, 'sms/campaigns', {
    body: { requestId: randomUUID(), title: 'پرونده خارج از محدوده', templateId, leadIds: [validLead.id] }, status: 404,
  });

  const snapshotLead = (await call(S.mgrA, 'leads', { body: { fullName: 'مخاطب پس از حذف قالب', mobilePhone: uniqueMobile(), companyName: 'شرکت آزمون', assignedTo: ids.repA2 } })).data.data;
  await call(S.repA2, `sms/preferences/${snapshotLead.id}`, { method: 'PATCH', body: { documented: true, status: 'granted', source: 'written' } });
  const snapshotCampaignId = randomUUID();
  await call(S.repA2, 'sms/campaigns', { body: { requestId: snapshotCampaignId, title: 'آزمون نگهداری متن صف', templateId, leadIds: [snapshotLead.id] } });
  await call(S.mgrA, `sms/templates/${templateId}`, { method: 'DELETE', body: {} });
  const snapshotRecipient = (await call(S.repA2, `sms/campaigns/${snapshotCampaignId}`)).data.data.recipients[0];
  const preservedDraft = (await call(S.repA2, `sms/campaigns/${snapshotCampaignId}/recipients/${snapshotRecipient.recipientId}/draft`)).data;
  assert.equal(preservedDraft.data.message, 'سلام مخاطب پس از حذف قالب از شرکت آزمون');
});
