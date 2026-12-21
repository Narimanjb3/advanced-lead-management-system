import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";

let server;
let baseUrl;

before(async () => {
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    env: { ...process.env, NODE_ENV: "production", DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused" },
    stdio: "ignore",
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error("Production server exited before starting");
    try { await fetch(baseUrl); return; } catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
  }
  throw new Error("Production server did not start");
});

after(() => { server?.kill(); });

test("production refuses demo profile selection and protected APIs before database access", async () => {
  const responses = await Promise.all([
    fetch(`${baseUrl}/api/workspace`),
    fetch(`${baseUrl}/api/workspace`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ profileId: "00000000-0000-4000-8000-000000000001" }) }),
    fetch(`${baseUrl}/api/leads`, { headers: { cookie: "dot_crm_profile=00000000-0000-4000-8000-000000000001" } }),
  ]);
  for (const response of responses) assert.equal(response.status, 503);
});
