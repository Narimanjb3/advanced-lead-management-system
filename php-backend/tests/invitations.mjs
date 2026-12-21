import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

test('invitation authorization, registration, role and single use', async () => {
  const password = process.env.SAZACRM_TEST_DB_PASSWORD;
  if (!password) throw new Error('Disposable test database password is required');
  const temporary = mkdtempSync(join(tmpdir(), 'saza-invite-'));
  const configPath = join(temporary, 'config.php');
  const quote = value => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  writeFileSync(configPath, `<?php return ['host'=>'127.0.0.1','port'=>${Number(process.env.SAZACRM_TEST_PORT || 3306)},'database'=>'crm_check','username'=>${quote(process.env.SAZACRM_TEST_DB_USER || 'root')},'password'=>${quote(password)}];`);
  const env = { ...process.env, SAZACRM_CONFIG_PATH: configPath };
  const root = resolve('php-backend');
  const admin = { email: 'admin@example.test', password: `Admin-${randomUUID()}` };
  execFileSync('php', [join(root, 'bin/admin.php'), admin.email], { env, input: admin.password });
  const origin = 'http://127.0.0.1:18397';
  const server = spawn('php', ['-S', '127.0.0.1:18397', join(root, 'public/index.php')], { env });
  const post = async (path, data, cookie = '', csrf = '') => {
    const response = await fetch(`${origin}/api/${path}`, { method: 'POST', headers: { origin, cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(data) });
    return { response, data: await response.json() };
  };
  try {
    await new Promise(resolveWait => setTimeout(resolveWait, 600));
    const login = await post('auth/login', admin);
    assert.equal(login.response.status, 200);
    const cookie = login.response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const csrf = cookie.match(/crm_csrf=(\w+)/)?.[1] || '';
    assert.equal((await post('invitations', { role: 'system_admin' })).response.status, 401);
    assert.equal((await post('invitations', { role: 'system_admin' }, cookie)).response.status, 403);
    assert.equal((await post('invitations', { role: 'unknown' }, cookie, csrf)).response.status, 400);
    const invite = await post('invitations', { role: 'sales_rep' }, cookie, csrf);
    assert.equal(invite.response.status, 200);
    const member = { token: invite.data.token, name: 'Test User', email: `${randomUUID()}@example.test`, phone: '09120000000', password: `Member-${randomUUID()}`, role: 'system_admin' };
    assert.equal((await post('auth/invitations/accept', { ...member, password: 'short' })).response.status, 400);
    assert.equal((await post('auth/invitations/accept', member)).response.status, 200);
    assert.equal((await post('auth/invitations/accept', member)).response.status, 400);
    const memberLogin = await post('auth/login', member);
    assert.equal(memberLogin.response.status, 200);
    const memberCookie = memberLogin.response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const me = await fetch(`${origin}/api/auth/me`, { headers: { cookie: memberCookie } });
    assert.equal((await me.json()).user.role, 'sales_rep');
    const memberCsrf = memberCookie.match(/crm_csrf=(\w+)/)?.[1] || '';
    assert.equal((await post('invitations', { role: 'system_admin' }, memberCookie, memberCsrf)).response.status, 403);
  } finally {
    server.kill();
    rmSync(temporary, { recursive: true, force: true });
  }
});
