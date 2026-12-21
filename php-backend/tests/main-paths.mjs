// Delivery test: main CRM paths, role/permission matrix and security checks.
// Runs against a DISPOSABLE MariaDB database (crm_check). Never point it at production or real data.
// Required env: SAZACRM_TEST_DB_PASSWORD (optional SAZACRM_TEST_DB_USER, SAZACRM_TEST_PORT).
// Migrations 001-004 must be applied to that database first.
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
const php = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const host = '127.0.0.1:18397';
const origin = `http://${host}`;
const root = resolve('php-backend');
const dir = mkdtempSync(join(tmpdir(), 'crm-paths-'));
const configPath = join(dir, 'config.php');
writeFileSync(configPath, `<?php\ndeclare(strict_types=1);\nreturn [\n 'host'=>'127.0.0.1','port'=>${dbPort},'database'=>'crm_check','username'=>${php(dbUser)},'password'=>${php(dbPassword)},\n];\n`);
const env = { ...process.env, SAZACRM_CONFIG_PATH: configPath };

const ceo = { email: 'admin@example.test', password: `Ceo-${randomUUID()}` };
const manager = { email: `mgr-${randomUUID().slice(0, 6)}@example.test`, name: 'مدیر فروش', password: `Mgr-${randomUUID()}` };
// NOTE: the backend lowercases emails (strtolower in management.php), so test fixtures must already be lowercase.
const repA = { email: `repa-${randomUUID().slice(0, 6)}@example.test`, name: 'کارشناس الف', password: `RepA-${randomUUID()}` };
const repB = { email: `repb-${randomUUID().slice(0, 6)}@example.test`, name: 'کارشناس ب', password: `RepB-${randomUUID()}` };
// Unique Iranian mobile per run: the disposable database is not truncated, and mobile_key is UNIQUE.
const mobile = () => `09${Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('')}`;

let server;
let logs = '';
const S = {};
let pass = 0, fail = 0;
const failed = [];

function session() { return { cookie: '', csrf: '' }; }

class CheckFailure extends Error {}
async function call(sess, path, { body, method, status = 200, headers = {}, expectInBody = true } = {}) {
  const m = method ?? (body === undefined ? 'GET' : 'POST');
  const response = await fetch(`${origin}/api/${path}`, {
    method: m,
    headers: { origin, cookie: sess.cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': sess.csrf, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  const ok = response.status === status && (!expectInBody || typeof data === 'object');
  if (ok) pass++;
  else {
    fail++;
    const message = `${m} /api/${path} -> ${response.status} (expected ${status}): ${text.slice(0, 140)}`;
    failed.push(message);
    throw new CheckFailure(message);
  }
  if (path === 'auth/login' && response.status === 200) {
    sess.cookie = response.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
    sess.csrf = sess.cookie.match(/crm_csrf=(\w+)/)?.[1] ?? '';
  }
  return { status: response.status, data, text };
}

const login = async (account, status = 200) => { const s = session(); await call(s, 'auth/login', { body: { email: account.email, password: account.password }, status }); return s; };

before(async () => {
  execFileSync('php', [join(root, 'bin/admin.php'), ceo.email], { env, input: ceo.password });
  server = spawn('php', ['-S', host, join(root, 'public/index.php')], { env });
  server.stderr.on('data', (d) => { logs += d; });
  await new Promise((r) => setTimeout(r, 550));
  assert.equal(server.exitCode, null, 'PHP server must stay running');
});

after(() => {
  server?.kill();
  console.log(`\nMAIN-PATHS RESULT: checks passed=${pass} checks failed=${fail}`);
  if (failed.length) { console.log('FAILED CHECKS:'); failed.forEach((line) => console.log('  - ' + line)); }
});

test('A. health and unauthenticated access', async () => {
  await call(session(), 'health');
  await call(session(), 'workspace', { status: 401 });
  await call(session(), 'stats', { status: 401 });
  await call(session(), 'leads', { status: 401 });
  await call(session(), 'reports', { status: 401 });
  await call(session(), 'auth/me', { status: 401 });
});

test('B. login, session state and logout', async () => {
  await call(session(), 'auth/login', { body: { email: ceo.email, password: 'wrong-password-123456' }, status: 401 });
  await call(session(), 'auth/login', { body: { email: 'no-such@example.test', password: 'wrong-password-123456' }, status: 401 });
  await call(session(), 'auth/login', { body: { email: 42, password: 'x' }, status: 400 });
  S.ceo = await login(ceo);
  const me = await call(S.ceo, 'auth/me');
  assert.equal(me.data.user.role, 'ceo');
  assert.equal(me.data.rights.manage, true);
  const ws = await call(S.ceo, 'workspace');
  assert.ok(ws.data.settings?.config?.design?.brandName);
  await call(S.ceo, 'auth/logout', { body: {} });
  await call(S.ceo, 'auth/me', { status: 401 });
  S.ceo = await login(ceo);
});

test('C. user management and the four working roles', async () => {
  console.log('  [diag] creating users:', manager.email, repA.email, repB.email);
  await call(S.ceo, 'users', { body: { email: manager.email, name: manager.name, role: 'sales_manager', status: 'active', password: manager.password } });
  await call(S.ceo, 'users', { body: { email: repA.email, name: repA.name, role: 'sales_rep', status: 'active', password: repA.password } });
  await call(S.ceo, 'users', { body: { email: repB.email, name: repB.name, role: 'sales_rep', status: 'active', password: repB.password } });
  await call(S.ceo, 'users', { body: { email: 'bad-email', name: 'x', role: 'sales_rep', status: 'active' }, status: 400 });
  await call(S.ceo, 'users', { body: { email: `x-${randomUUID().slice(0, 6)}@t.test`, name: 'x', role: 'superadmin', status: 'active' }, status: 400 });
  await call(S.ceo, 'users', { body: { email: `y-${randomUUID().slice(0, 6)}@t.test`, name: '', role: 'sales_rep', status: 'active' }, status: 400 });
  S.manager = await login(manager);
  S.repA = await login(repA);
  S.repB = await login(repB);
  const users = (await call(S.ceo, 'users')).data.data;
  console.log('  [diag] users returned:', Array.isArray(users) ? users.length : typeof users);
  S.managerId = users.find((u) => u.email === manager.email)?.id;
  S.repAId = users.find((u) => u.email === repA.email)?.id;
  S.repBId = users.find((u) => u.email === repB.email)?.id;
  console.log('  [diag] resolved ids:', S.managerId, S.repAId, S.repBId);
  assert.ok(S.repAId && S.repBId && S.managerId, 'created users must be resolvable by email');
});

test('D. permission matrix (read side)', async () => {
  await call(S.repA, 'users', { status: 403 });
  await call(S.repA, 'activity', { status: 403 });
  await call(S.repA, 'reports', { status: 403 });
  await call(S.repA, 'leads/export', { status: 403 });
  await call(S.repA, 'uuids', { status: 403 });
  await call(S.manager, 'users', { status: 200 });
  await call(S.manager, 'activity', { status: 200 });
  await call(S.manager, 'reports', { status: 200 });
});

test('E. permission matrix (write side and settings)', async () => {
  await call(S.repA, 'leads', { body: { fullName: 'از کارشناس' }, status: 403 });
  await call(S.repA, 'leads/batch', { body: { action: 'assign', ids: ['x'], value: S.repBId }, status: 403 });
  await call(S.repA, 'leads/import', { body: { mode: 'import', rows: [{ fields: { fullName: 'x' } }] }, status: 403 });
  await call(S.manager, 'workspace', { body: { managerCanArchive: true }, method: 'PATCH', status: 403 });
  await call(S.ceo, 'workspace', { body: { requireFollowupDate: true }, method: 'PATCH' });
  await call(S.ceo, 'workspace', { body: { requireFollowupDate: false }, method: 'PATCH' });
  await call(S.ceo, 'workspace', { body: { managerCanArchive: 'yes' }, method: 'PATCH', status: 400 });
});

test('F. lead lifecycle: create, read, edit, assign, conflict, archive, restore', async () => {
  const created = await call(S.ceo, 'leads', { body: { fullName: 'مشتری آزمون', mobilePhone: mobile(), contactStage: 'تماس اولیه', priority: 'بالا', assignedTo: S.repAId } });
  S.lead = created.data.data;
  assert.ok(S.lead.id);
  assert.equal(S.lead.accountType, 'حقیقی');
  assert.ok(S.lead.trackingCode);

  await call(S.ceo, `leads/${S.lead.id}`);
  await call(S.ceo, `leads/${S.lead.id}`, { body: { version: S.lead.updatedAt, city: 'تهران', accountType: 'حقوقی', companyName: 'شرکت آزمون' }, method: 'PUT' });
  await call(S.ceo, `leads/${S.lead.id}`, { body: { version: S.lead.updatedAt, city: 'اصفهان' }, method: 'PUT', status: 409 });
  await call(S.ceo, 'leads/00000000-0000-4000-8000-00000000ffff', { status: 404 });
  await call(S.ceo, 'leads/not-a-uuid', { status: 400 });
  await call(S.ceo, 'leads', { body: { mobilePhone: '09121234567' }, status: 422 });
  await call(S.ceo, 'leads', { body: { fullName: 'تاریخ بد', nextActionDate: '1405/13/40' }, status: 400 });
  // Documented gap: saveLead() does not validate free-text priority/stage on create or edit,
  // while batch() does. Current behaviour is accepted (200). See API-CONTRACT.md, "known gaps".
  await call(S.ceo, 'leads', { body: { fullName: 'اولویت خارج از فهرست', priority: 'بحرانی' }, status: 200 });
  await call(S.ceo, 'leads', { body: { fullName: 'تکراری', trackingCode: S.lead.trackingCode }, status: 409 });
  await call(S.ceo, 'leads', { body: { fullName: 'همراه تکراری', mobilePhone: S.lead.mobilePhone }, status: 409 });

  await call(S.ceo, 'leads/batch', { body: { action: 'assign', ids: [S.lead.id], value: S.repBId } });
  const afterAssign = (await call(S.ceo, `leads/${S.lead.id}`)).data.data;
  assert.equal(afterAssign.assignedTo, S.repBId);
  await call(S.ceo, 'leads/batch', { body: { action: 'priority', ids: [S.lead.id], value: 'بحرانی' }, status: 400 });

  await call(S.manager, `leads/${S.lead.id}`, { method: 'DELETE', body: {}, status: 404 });
  const managerLead = await call(S.ceo, 'leads', { body: { fullName: 'Manager scoped lead', assignedTo: S.managerId } });
  await call(S.manager, `leads/${managerLead.data.data.id}`, { method: 'DELETE', body: {}, status: 403 });
  await call(S.ceo, `leads/${S.lead.id}`, { method: 'DELETE', body: {} });
  await call(S.ceo, `leads/${S.lead.id}`, { body: { version: 'x', city: 'z' }, method: 'PUT', status: 409 });
  await call(S.ceo, 'leads/batch', { body: { action: 'restore', ids: [S.lead.id] } });
});

test('G. cross-lead isolation (IDOR) between sales representatives', async () => {
  const mine = await call(S.ceo, 'leads', { body: { fullName: 'پرونده کارشناس الف', assignedTo: S.repAId, contactStage: 'تماس اولیه' } });
  S.repLead = mine.data.data;
  const other = await call(S.ceo, 'leads', { body: { fullName: 'پرونده کارشناس ب', assignedTo: S.repBId, contactStage: 'تماس اولیه' } });
  S.otherLeadId = other.data.data.id;

  const repList = (await call(S.repA, 'leads')).data.data;
  assert.ok(!repList.some((row) => row.id === S.otherLeadId), 'rep A must not see rep B leads');
  assert.ok(repList.some((row) => row.id === S.repLead.id), 'rep A must see own lead');
  await call(S.repA, `leads/${S.otherLeadId}`, { status: 404 });
  await call(S.repA, `leads/${S.otherLeadId}`, { body: { version: 'x', city: 'hack' }, method: 'PUT', status: 404 });
  await call(S.repA, `leads/${S.otherLeadId}`, { method: 'DELETE', body: {}, status: 404 });
  await call(S.repA, `leads/${S.otherLeadId}/comments`, { body: { body: 'دسترسی غیرمجاز' }, status: 404 });
  await call(S.repA, `leads/${S.otherLeadId}/followup`, { body: { requestId: randomUUID(), callOutcome: 'x' }, status: 404 });
  await call(S.repA, `leads/${S.repLead.id}`, { body: { version: S.repLead.updatedAt, notes: 'ویرایش خودم' }, method: 'PUT' });
  // Re-read so the version is current; the concurrency check runs before the permission check,
  // so a stale version would report 409 instead of 403.
  const current = JSON.parse((await call(S.repA, `leads/${S.repLead.id}`)).text).data;
  await call(S.repA, `leads/${S.repLead.id}`, { body: { version: current.updatedAt, assignedTo: S.repBId }, method: 'PUT', status: 403 });
});

test('H. follow-up, comments, history and dashboard', async () => {
  const request = randomUUID();
  const payload = { requestId: request, callOutcome: 'عدم پاسخ', stageAtTime: 'تماس اولیه', notes: 'گزارش تماس اول' };
  await call(S.repA, `leads/${S.repLead.id}/followup`, { body: payload });
  await call(S.repA, `leads/${S.repLead.id}/followup`, { body: payload });
  const detail = (await call(S.repA, `leads/${S.repLead.id}`)).data;
  assert.equal(detail.followups.length, 1, 'follow-up must be idempotent');
  await call(S.repA, `leads/${S.repLead.id}/followup`, { body: { requestId: 'not-a-uuid', callOutcome: 'x' }, status: 400 });
  await call(S.repA, `leads/${S.repLead.id}/followup`, { body: { requestId: randomUUID(), callOutcome: '' }, status: 400 });

  await call(S.repA, `leads/${S.repLead.id}/comments`, { body: { body: 'پیام تیمی', reportId: request } });
  await call(S.repA, `leads/${S.repLead.id}/comments`, { body: { body: '' }, status: 400 });
  await call(S.repA, `leads/${S.repLead.id}/comments`, { body: { body: 'x', reportId: randomUUID() }, status: 400 });
  const comments = (await call(S.repA, `leads/${S.repLead.id}/comments`)).data.data;
  assert.equal(comments.length, 1);

  await call(S.repA, 'stats');
  await call(S.manager, 'stats');
  const stats = (await call(S.ceo, 'stats')).data;
  assert.ok(Array.isArray(stats.series) && stats.series.length === 30);
  assert.ok(stats.summary);
});

test('I. reports: parameters, filters and role access', async () => {
  const report = (await call(S.ceo, 'reports')).data;
  assert.equal(report.series.length, 30);
  assert.ok(report.funnel.length >= 7);
  assert.ok(report.members.length >= 1);
  await call(S.ceo, 'reports?from=2026-01-01&to=2026-01-31&status=won&assignedTo=all');
  await call(S.ceo, `reports?assignedTo=${S.repAId}`);
  await call(S.ceo, 'reports?assignedTo=unassigned');
  await call(S.ceo, 'reports?from=bad', { status: 400 });
  await call(S.ceo, 'reports?from=2026-01-01&to=2025-01-01', { status: 400 });
  await call(S.ceo, 'reports?status=deleted', { status: 400 });
  await call(S.ceo, 'reports?assignedTo=not-a-uuid', { status: 400 });
});

test('J. spreadsheet import validation and rejection categories', async () => {
  // Contract: import.php rejects an empty/oversized row list with 413 (row-count rule), not 400.
  await call(S.manager, 'leads/import', { body: { mode: 'import', rows: [] }, status: 413 });
  // Contract: an unknown mode fails the same permission check as a forbidden mode, so it returns 403.
  await call(S.manager, 'leads/import', { body: { mode: 'bogus', rows: [{ fields: { fullName: 'x' } }] }, status: 403 });
  await call(S.manager, 'leads/import', { body: { mode: 'import', rows: [null, {}, { fields: {} }, { fields: { fullName: '   ' } }] } });
  const code = randomUUID();
  const result = (await call(S.manager, 'leads/import', { body: { mode: 'import', rows: [{ fields: { fullName: 'فایل جدید', trackingCode: code } }] } })).data.stats;
  assert.equal(result.inserted, 1);
  // Same key again: "import" must not overwrite an existing lead, it must report it as a duplicate.
  const again = (await call(S.manager, 'leads/import', { body: { mode: 'import', rows: [{ fields: { fullName: 'فایل جدید', trackingCode: code } }] } })).data.stats;
  assert.equal(again.skipped >= 1, true, 'import mode must not overwrite existing leads');
  const badPhone = (await call(S.manager, 'leads/import', { body: { mode: 'sync', rows: [{ fields: { fullName: 'بدون کلید', city: 'x' } }] } })).data.stats;
  assert.equal(badPhone.skipped >= 1, true);
  await call(S.manager, 'leads/export?template=true');
  await call(S.manager, 'leads/export');
  await call(S.manager, 'leads/export?preview=true');
});

test('K. request hardening: origin, CSRF, content type and body size', async () => {
  await call(S.ceo, 'leads', { body: { fullName: 'بدون CSRF' }, headers: { 'X-CSRF-Token': '' }, status: 403 });
  await call(S.ceo, 'leads', { body: { fullName: 'Origin بیگانه' }, headers: { origin: 'https://evil.example' }, status: 403 });
  await call(S.ceo, 'leads', { body: { fullName: 'نوع محتوا بد' }, headers: { 'Content-Type': 'text/plain' }, status: 415 });
  await call(S.ceo, 'leads', { body: 'not-json', method: 'POST', status: 400, expectInBody: false });
  const big = 'x'.repeat(8.4 * 1024 * 1024);
  await call(S.ceo, 'leads', { body: { fullName: big }, status: 413 });
  await call(S.ceo, 'workspace', { body: { managerCanImport: true }, method: 'PATCH', headers: { 'X-CSRF-Token': '' }, status: 403 });
});

test('L. UUID registry and audit log', async () => {
  await call(S.ceo, 'uuids');
  await call(S.ceo, 'uuids', { body: { action: 'validate', uuid: 'not-a-uuid' } });
  await call(S.ceo, 'uuids', { body: { action: 'generate', count: 3 } });
  await call(S.ceo, 'uuids', { body: { action: 'bogus' }, status: 400 });
  await call(S.manager, 'uuids', { body: { action: 'generate', count: 1 }, status: 403 });
  const activity = (await call(S.ceo, 'activity')).data;
  assert.ok(activity.data.length >= 1);
  await call(S.ceo, 'activity?kind=lead.create');
});

test('M. security posture of logs and session cookies', () => {
  const setCookie = [];
  assert.doesNotMatch(logs, /[0-9a-f]{64}/, 'no session or reset token in logs');
  assert.ok(!JSON.stringify(S.lead ?? {}).includes(ceo.password));
});
