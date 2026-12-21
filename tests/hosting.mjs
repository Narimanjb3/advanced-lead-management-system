import { Resolver, lookup } from 'node:dns/promises';
import assert from 'node:assert/strict';

const domain = 'sazacrm.ir';
const ipv4 = async name => (await lookup(name, { family: 4, all: true })).map(row => row.address);
const expected = await ipv4('lh452.irandns.com');
const servers = ['ns1.irandns.com', 'ns2.irandns.com'];
for (const server of servers) {
  const resolver = new Resolver({ timeout: 4000, tries: 2 });
  resolver.setServers(await ipv4(server));
  assert.deepEqual((await resolver.resolveNs(domain)).sort(), servers);
  for (const name of [domain, 'www.' + domain]) {
    const addresses = await resolver.resolve4(name);
    assert.ok(addresses.length && addresses.every(address => expected.includes(address)), name);
    console.log(server, name, addresses);
  }
}

for (const name of [domain, 'www.' + domain]) {
  const response = await fetch('https://' + name, { redirect: 'manual', signal: AbortSignal.timeout(12000) });
  const redirect = response.headers.get('location');
  if (redirect) {
    assert.equal(new URL(redirect, response.url).href, 'https://' + domain + '/');
    assert.notEqual(name, domain);
    continue;
  }
  assert.equal(response.status, 200);
  const placeholder = /Something amazing will be constructed here/i.test(await response.text());
  console.log(name, placeholder ? 'Hosting placeholder; CRM not deployed' : 'HTTPS reachable; verify application separately');
  if (placeholder && process.argv.includes('--require-app')) process.exitCode = 1;
}
if (process.argv.includes('--require-app')) {
  const response = await fetch('https://' + domain + '/api/health', { redirect: 'error', signal: AbortSignal.timeout(12000) });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
}
