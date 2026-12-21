import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { RequestError, request } from "../src/components/dot/ui";

const originalFetch = globalThis.fetch;
const originalMode = process.env.NEXT_PUBLIC_PHP;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalMode === undefined) delete process.env.NEXT_PUBLIC_PHP;
  else process.env.NEXT_PUBLIC_PHP = originalMode;
  Reflect.deleteProperty(globalThis, "document");
});

test("workspace errors retain HTTP status independently of message", async () => {
  process.env.NEXT_PUBLIC_PHP = "1";
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "A different message" }), { status: 401 });
  await assert.rejects(request("/api/workspace"), (error: unknown) => error instanceof RequestError && error.status === 401 && error.message === "A different message");
  globalThis.fetch = async () => new Response("unavailable", { status: 503 });
  await assert.rejects(request("/api/workspace"), (error: unknown) => error instanceof RequestError && error.status === 503);
});

test("write requests preserve caller headers and attach CSRF", async () => {
  process.env.NEXT_PUBLIC_PHP = "1";
  Object.defineProperty(globalThis, "document", { configurable: true, value: { cookie: "crm_csrf=abcdef" } });
  globalThis.fetch = async (_url, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Accept"), "application/json");
    assert.equal(headers.get("X-CSRF-Token"), "abcdef");
    assert.equal(headers.get("Content-Type"), "application/json");
    return Response.json({ ok: true });
  };
  assert.deepEqual(await request("/api/leads", { method: "POST", headers: { Accept: "application/json" }, body: "{}" }), { ok: true });
});
