// Integration tests for migration 005 case-management features.
// DISPOSABLE DATABASE ONLY (crm_check). Requires migrations 001-005 and SAZACRM_TEST_DB_PASSWORD.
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
const dir = mkdtempSync(join(tmpdir(), 'crm-cases-'));
const configPath = join(dir, 'config.php');
writeFileSync(configPath, `<?php\ndeclare(strict_types=1);\nreturn ['host'=>'127.0.0.1','port'=>${dbPort},'database'=>'crm_check','username'=>${php(dbUser)},'password'=>${php(dbPassword)},'storage_path'=>${php(join(dir, 'storage'))}];\n`);
const env = { ...process.env, SAZACRM_CONFIG_PATH: configPath };
const ceo = { email: 'admin@example.test', password: `Ceo-${randomUUID()}` };
const repA = { email: `repa-${randomUUID().slice(0, 8)}@example.test`, name: 'کارشناس الف', password: `Rep-${randomUUID()}` };
const repB = { email: `repb-${randomUUID().slice(0, 8)}@example.test`, name: 'کارشناس ب', password: `Rep-${randomUUID()}` };
const repC = { email: `repc-${randomUUID().slice(0, 8)}@example.test`, name: 'کارشناس ج', password: `Rep-${randomUUID()}` };
let server;
const S = {};

before(async () => {
  execFileSync('php', [join(root, 'bin/admin.php'), ceo.email], { env, input: ceo.password });
  server = spawn('php', ['-S', host, join(root, 'public/index.php')], { env });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(server.exitCode, null);
});
after(() => server?.kill());

function session() { return { cookie: '', csrf: '' }; }
async function call(sess, path, options = {}) {
  const { body, raw, method = raw || body !== undefined ? 'POST' : 'GET', status = 200, headers = {} } = options;
  const response = await fetch(`${origin}/api/${path}`, {
    method,
    headers: { origin, cookie: sess.cookie, ...(raw ? {} : { 'Content-Type': 'application/json' }), 'X-CSRF-Token': sess.csrf, ...headers },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await response.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  assert.equal(response.status, status, `${method} /api/${path} -> ${response.status} expected ${status}: ${text.slice(0, 180)}`);
  if (path === 'auth/login' && response.status === 200) {
    sess.cookie = response.headers.getSetCookie().map((i) => i.split(';')[0]).join('; ');
    sess.csrf = sess.cookie.match(/crm_csrf=(\w+)/)?.[1] ?? '';
  }
  return { status: response.status, data, text, response };
}
const login = async (account) => { const s = session(); await call(s, 'auth/login', { body: account }); return s; };

test('setup users and a tagged lead', async () => {
  S.ceo = await login(ceo);
  await call(S.ceo, 'users', { body: { email: repA.email, name: repA.name, role: 'sales_rep', status: 'active', password: repA.password } });
  await call(S.ceo, 'users', { body: { email: repB.email, name: repB.name, role: 'sales_rep', status: 'active', password: repB.password } });
  await call(S.ceo, 'users', { body: { email: repC.email, name: repC.name, role: 'sales_rep', status: 'active', password: repC.password } });
  const users = (await call(S.ceo, 'users')).data.data;
  S.repAId = users.find((u) => u.email === repA.email).id;
  S.repBId = users.find((u) => u.email === repB.email).id;
  const created = await call(S.ceo, 'leads', { body: { fullName: 'پرونده مدیریت案例', assignedTo: S.repAId, contactStage: 'تماس اولیه', tags: ['مهم', 'پیگیری'] } });
  S.leadId = created.data.data.id;
  const fetched = (await call(S.ceo, `leads/${S.leadId}`)).data.data;
  assert.deepEqual(fetched.tags, ['مهم', 'پیگیری']);
});

test('saved views: personal for rep, shared only for managers', async () => {
  S.repA = await login(repA);
  const personal = await call(S.repA, 'views', { body: { name: 'نمای من', scope: 'personal', query: { status: 'active', priority: ['فوری'] } } });
  assert.ok(personal.data.data.id);
  await call(S.repA, 'views', { body: { name: 'مشترک کارشناس', scope: 'shared', query: {} }, status: 403 });
  const listForRep = (await call(S.repA, 'views')).data.data;
  assert.ok(listForRep.some((v) => v.name === 'نمای من' && v.scope === 'personal'));
  await call(S.ceo, 'views', { body: { name: 'نمای مشترک مدیر', scope: 'shared', query: { assignedTo: S.repAId } } });
  const listForCeo = (await call(S.ceo, 'views')).data.data;
  assert.ok(listForCeo.some((v) => v.name === 'نمای مشترک مدیر' && v.scope === 'shared'));
});

test('controlled bulk preview, execution, replay and partial failure', async () => {
  const second = await call(S.ceo, 'leads', { body: { fullName: 'پرونده گروهی دوم', assignedTo: S.repAId } });
  S.lead2 = second.data.data.id;
  const previewKey = randomUUID();
  const preview = await call(S.ceo, 'leads/bulk', { body: { requestId: previewKey, action: 'add_tag', tags: ['گروهی'], ids: [S.leadId, S.lead2], dryRun: true } });
  assert.equal(preview.data.total, 2); assert.equal(preview.data.succeeded, 2); assert.equal(preview.data.failed, 0);
  assert.equal((await call(S.ceo, 'leads/bulk', { body: { requestId: previewKey, action: 'add_tag', tags: ['گروهی'], ids: [S.leadId, S.lead2], dryRun: true } })).data.replay, true);

  const runKey = randomUUID();
  const run = await call(S.ceo, 'leads/bulk', { body: { requestId: runKey, action: 'add_tag', tags: ['گروهی', 'اولویت‌دار'], ids: [S.leadId, S.lead2] } });
  assert.equal(run.data.succeeded, 2); assert.equal(run.data.failed, 0);
  const replay = await call(S.ceo, 'leads/bulk', { body: { requestId: runKey, action: 'add_tag', tags: ['گروهی', 'اولویت‌دار'], ids: [S.leadId, S.lead2] } });
  assert.equal(replay.data.replay, true); assert.equal(replay.data.succeeded, 2);

  const lead = (await call(S.ceo, `leads/${S.leadId}`)).data.data;
  assert.ok(lead.tags.includes('گروهی') && lead.tags.includes('اولویت‌دار'));

  const partial = await call(S.ceo, 'leads/bulk', { body: { action: 'add_note', note: 'یادداشت گروهی کنترل‌شده', ids: [S.leadId, randomUUID()] } });
  assert.equal(partial.data.succeeded, 1); assert.equal(partial.data.failed, 1);
  const comments = (await call(S.ceo, `leads/${S.leadId}/comments`)).data.data;
  assert.ok(comments.some((c) => c.body === 'یادداشت گروهی کنترل‌شده'));

  await call(S.repA, 'leads/bulk', { body: { action: 'stage', value: 'جلسه حضوری', ids: [S.leadId] }, status: 403 });
  await call(S.ceo, 'leads/bulk', { body: { action: 'bogus', ids: [S.leadId] }, status: 400 });
});

test('assignment and stage history is recorded', async () => {
  const current = (await call(S.ceo, `leads/${S.leadId}`)).data.data;
  await call(S.ceo, `leads/${S.leadId}`, { method: 'PUT', body: { version: current.updatedAt, contactStage: 'جلسه حضوری' } });
  await call(S.ceo, 'leads/bulk', { body: { action: 'assign', value: S.repBId, ids: [S.leadId] } });
  const history = (await call(S.ceo, `leads/${S.leadId}/history`)).data.data;
  assert.ok(history.some((h) => h.type === 'stage' && h.toStage === 'جلسه حضوری'));
  assert.ok(history.some((h) => h.type === 'assignment' && h.toUser === repB.name), 'assignment history should include target name');
});

test('attachments upload, list, download, unsafe rejection and cross-rep denial', async () => {
  const form = new FormData();
  form.append('file', new Blob(['محتوای پیوست آزمایشی'], { type: 'text/plain' }), 'case-note.txt');
  const uploaded = await call(S.ceo, `leads/${S.leadId}/attachments`, { raw: form });
  const attachmentId = uploaded.data.data.id;
  const list = (await call(S.ceo, `leads/${S.leadId}/attachments`)).data.data;
  assert.equal(list.length, 1);
  const downloaded = await call(S.ceo, `leads/${S.leadId}/attachments/${attachmentId}/download`);
  assert.match(downloaded.text, /محتوای پیوست آزمایشی/);

  const bad = new FormData();
  bad.append('file', new Blob(['<?php echo "unsafe";'], { type: 'application/x-php' }), 'shell.php');
  await call(S.ceo, `leads/${S.leadId}/attachments`, { raw: bad, status: 415 });

  S.repC = await login(repC);
  await call(S.repC, `leads/${S.leadId}/attachments`, { status: 404 });
  await call(S.repC, `leads/${S.leadId}/history`, { status: 404 });
});

test('rich reports expose new real fields and selected export is scoped', async () => {
  const report = (await call(S.ceo, 'reports')).data;
  assert.ok(Array.isArray(report.sources));
  assert.ok(Array.isArray(report.transitions));
  assert.equal(typeof report.totals.assigned, 'number');
  assert.equal(typeof report.totals.overdue, 'number');
  assert.equal(typeof report.totals.conversionRate, 'number');
  const exported = await call(S.ceo, `leads/export?ids=${S.leadId},${S.lead2}`);
  assert.ok(Array.isArray(exported.data.data));
  assert.ok(exported.data.data.some((row) => row.id === S.leadId));
  await call(S.repC, `leads/export?ids=${S.leadId}`, { status: 403 });
});
