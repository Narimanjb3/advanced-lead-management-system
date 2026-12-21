// Integration test for password recovery, session revocation, role gating and reports.
// Runs against a DISPOSABLE MariaDB database (default name crm_check). Never point it at production.
// Required env: SAZACRM_TEST_DB_PASSWORD (and optional SAZACRM_TEST_DB_USER, default root,
// SAZACRM_TEST_PORT, default 3306). Migrations 001-004 must be applied to that database first.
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
const phpString = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const host = '127.0.0.1:18397';
const origin = `http://${host}`;
const root = resolve('php-backend');

const dir = mkdtempSync(join(tmpdir(), 'crm-recovery-'));
const configPath = join(dir, 'config.php');
writeFileSync(configPath, `<?php\ndeclare(strict_types=1);\nreturn [\n  'host' => '127.0.0.1',\n  'port' => ${dbPort},\n  'database' => 'crm_check',\n  'username' => ${phpString(dbUser)},\n  'password' => ${phpString(dbPassword)},\n  'reset_base_url' => ${phpString(origin + '/reset-password')},\n];\n`);
const env = { ...process.env, SAZACRM_CONFIG_PATH: configPath };

const adminEmail = 'admin@example.test';
const adminPassword = `Admin-${randomUUID()}`;
const managerEmail = `manager-${randomUUID().slice(0, 8)}@example.test`;
const repEmail = `rep-${randomUUID().slice(0, 8)}@example.test`;
const managerPassword = `Manager-${randomUUID()}`;
const repPassword = `Rep-${randomUUID()}`;
const newRepPassword = `NewRep-${randomUUID()}`;

let server;
let logs = '';

before(async () => {
  execFileSync('php', [join(root, 'bin/admin.php'), adminEmail], { env, input: adminPassword });
  server = spawn('php', ['-S', host, join(root, 'public/index.php')], { env });
  server.stderr.on('data', (data) => { logs += data; });
  await new Promise((resolveWait) => setTimeout(resolveWait, 550));
  assert.equal(server.exitCode, null, 'PHP server must stay running');
});

after(() => { server?.kill(); });

function newSession() {
  return { cookie: '', csrf: '' };
}

async function call(session, path, { body, method = body === undefined ? 'GET' : 'POST', status = 200, headers = {} } = {}) {
  const response = await fetch(`${origin}/api/${path}`, {
    method,
    headers: { origin, cookie: session.cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  assert.equal(response.status, status, `${method} ${path} -> ${response.status}: ${text.slice(0, 160)}`);
  if (path === 'auth/login' && response.status === 200) {
    session.cookie = response.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
    session.csrf = session.cookie.match(/crm_csrf=(\w+)/)[1];
  }
  return { data, text };
}

async function login(email, password, status = 200) {
  const session = newSession();
  await call(session, 'auth/login', { body: { email, password }, status });
  return session;
}

const state = {};

test('setup: CEO creates manager and sales representative accounts', async () => {
  state.admin = await login(adminEmail, adminPassword);
  const me = await call(state.admin, 'auth/me');
  assert.equal(me.data.user.role, 'ceo');
  assert.equal(me.data.rights.reports, true);
  await call(state.admin, 'users', { body: { email: managerEmail, name: 'مدیر فروش آزمون', role: 'sales_manager', status: 'active', password: managerPassword } });
  await call(state.admin, 'users', { body: { email: repEmail, name: 'کارشناس آزمون', role: 'sales_rep', status: 'active', password: repPassword } });
  const users = (await call(state.admin, 'users')).data.data;
  state.repId = users.find((user) => user.email === repEmail).id;
  assert.ok(state.repId);
});

test('setup: a lead with a follow-up exists for reporting', async () => {
  const created = await call(state.admin, 'leads', { body: { fullName: 'سرنخ گزارش آزمون', assignedTo: state.repId, contactStage: 'تماس اولیه', trackingCode: randomUUID() } });
  state.leadId = created.data.data.id;
  await call(state.admin, `leads/${state.leadId}/followup`, { body: { requestId: randomUUID(), callOutcome: 'عدم پاسخ', stageAtTime: 'تماس اولیه' } });
});

test('reports: CEO receives a complete, documented response', async () => {
  const { data } = await call(state.admin, 'reports');
  assert.equal(data.range.timezone, 'Asia/Tehran');
  assert.equal(data.series.length, 30);
  assert.ok(data.totals.leads >= 1);
  assert.ok(data.totals.reports >= 1);
  assert.equal(data.empty, false);
  assert.ok(data.funnel.length >= 7);
  // Leads are attributed to the current assignee; reports to the user who logged them (the CEO here).
  assert.ok(data.members.some((member) => member.userId === state.repId && member.leads >= 1 && member.reports === 0));
  assert.ok(data.members.some((member) => member.reports >= 1));
  for (const key of ['leads', 'closeRate', 'funnel', 'reports']) assert.ok(data.definitions[key], `definition ${key}`);
});

test('reports: invalid parameters are rejected with 400', async () => {
  await call(state.admin, 'reports?from=2026-13-01', { status: 400 });
  await call(state.admin, 'reports?from=2026-05-10&to=2026-05-01', { status: 400 });
  await call(state.admin, 'reports?from=2000-01-01&to=2100-01-01', { status: 400 });
  await call(state.admin, 'reports?from=2026-02-30', { status: 400 });
  await call(state.admin, 'reports?status=bogus', { status: 400 });
  await call(state.admin, 'reports?assignedTo=not-a-uuid', { status: 400 });
});

test('reports: sales representative is denied and manager is allowed', async () => {
  state.rep = await login(repEmail, repPassword);
  const repMe = await call(state.rep, 'auth/me');
  assert.equal(repMe.data.rights.reports, false);
  await call(state.rep, 'reports', { status: 403 });
  state.manager = await login(managerEmail, managerPassword);
  const managerReport = await call(state.manager, 'reports');
  assert.equal(managerReport.data.range.timezone, 'Asia/Tehran');
});

test('recovery: forgot-password answers identically and never returns a token', async () => {
  const unknown = await call(newSession(), 'auth/password/forgot', { body: { email: `nobody-${randomUUID()}@example.test` } });
  const known = await call(newSession(), 'auth/password/forgot', { body: { email: repEmail } });
  assert.equal(unknown.data.ok, true);
  assert.equal(known.data.ok, true);
  assert.equal(unknown.data.message, known.data.message);
  assert.doesNotMatch(known.text, /[0-9a-f]{64}/);
  await call(newSession(), 'auth/password/forgot', { body: { email: 123 }, status: 400 });
  await call(newSession(), 'auth/password/forgot', { body: { email: repEmail }, headers: { origin: 'https://evil.example' }, status: 403 });
});

test('recovery: operator tool issues a link; reset succeeds once and revokes sessions', async () => {
  assert.throws(() => execFileSync('php', [join(root, 'bin/issue-reset.php'), `unknown-${randomUUID()}@example.test`], { env, stdio: 'pipe' }));
  const link = execFileSync('php', [join(root, 'bin/issue-reset.php'), repEmail], { env, encoding: 'utf8' });
  const token = link.match(/#token=([0-9a-f]{64})/)?.[1];
  assert.ok(token, 'token must be printed by the operator tool');

  await call(newSession(), 'auth/password/reset', { body: { token: 'not-a-token', password: newRepPassword }, status: 400 });
  await call(newSession(), 'auth/password/reset', { body: { token, password: 'short' }, status: 400 });
  await call(newSession(), 'auth/password/reset', { body: { token, password: newRepPassword } });
  await call(newSession(), 'auth/password/reset', { body: { token, password: `${newRepPassword}-x` }, status: 400 });

  await call(state.rep, 'auth/me', { status: 401 });
  await login(repEmail, repPassword, 401);
  await login(repEmail, newRepPassword);
});

test('logout ends the current session', async () => {
  const session = await login(managerEmail, managerPassword);
  await call(session, 'auth/logout', { body: {} });
  await call(session, 'auth/me', { status: 401 });
});

test('server log does not contain reset tokens or passwords', () => {
  assert.doesNotMatch(logs, /[0-9a-f]{64}/);
  assert.doesNotMatch(logs, new RegExp(newRepPassword));
});
