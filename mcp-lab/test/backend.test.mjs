import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMcpLabServer } from '../backend/server.mjs';
import { bundlePath, listen, headers, deferred, deadline } from './helpers.mjs';
const input = { url: 'https://example.test/mcp', toolName: 'search', arguments: {}, auth: 'sso' };
async function lab(t, options) {
  const server = createMcpLabServer(options); const origin = await listen(server); t.after(() => server.closeLab());
  const call = (args = input, overrides = {}) => fetch(origin + '/api/mcp/invoke', { method: 'POST', headers: { ...headers(origin), ...overrides }, body: JSON.stringify(args) });
  return { server, origin, call };
}
test('backend rejects foreign origins, credential fields and non-MCP paths before SDK execution', async t => {
  let calls = 0;
  const { call, origin } = await lab(t, { loadClient: () => { calls++; return {}; } });
  for (const override of [{ Origin: 'https://attacker.test' }, { Origin: '' }, { 'X-MCP-Lab': '' }, { 'x-forwarded-host': 'public.example.test' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await call(input, override)).status, 403);
  assert.equal((await call({ ...input, headers: {} })).status, 400); assert.equal(calls, 0);
  const missing = await fetch(origin + '/api/arbitrary', { headers: headers(origin) }); assert.equal(missing.status, 404);
  assert.equal((await call(input, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await call({ ...input, arguments: { text: 'x'.repeat(270000) } })).status, 413);
});
test('copied SDK preserves one native response and sanitizes upstream diagnostics without replay', async t => {
  const { createBackendClient } = await import(pathToFileURL(path.join(await bundlePath(), 'backend/bridge.mjs')));
  const requests = []; let fail = false;
  const bridge = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk); requests.push(JSON.parse(Buffer.concat(chunks)));
    assert.equal(req.url, '/webapps/actions/call'); assert.equal(req.headers.authorization, 'Bearer synthetic-only');
    res.writeHead(fail ? 400 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(fail ? { ok: false, error: { code: 'mcp_outcome_unknown', message: 'private-token-diagnostic' } } : { ok: true, result: { mcp: { content: [], structuredContent: { total: 2 }, isError: true } } }));
  });
  const bridgeOrigin = await listen(bridge); t.after(() => { bridge.closeAllConnections(); return new Promise(r => bridge.close(r)); });
  const { call, origin } = await lab(t, { loadClient: () => createBackendClient({ url: bridgeOrigin + '/webapps', token: 'synthetic-only' }) });
  assert.deepEqual((await (await fetch(origin + '/api/status', { headers: headers(origin) })).json()).result, { mcp: true });
  const value = await (await call()).json(); assert.equal(value.result.mcp.isError, true);
  assert.deepEqual(requests, [{ action: 'mcp.invoke', args: input }]);
  fail = true; const error = await (await call()).json(); assert.equal(error.error.code, 'mcp_outcome_unknown'); assert.equal(JSON.stringify(error).includes('private-token'), false); assert.equal(requests.length, 2);
});
test('backend cancellation disconnects the SDK request exactly once', async t => {
  const { createBackendClient } = await import(pathToFileURL(path.join(await bundlePath(), 'backend/bridge.mjs')));
  const started = deferred(), closed = deferred(); let calls = 0;
  const bridge = http.createServer(async (req, res) => { for await (const chunk of req) { /* drain */ } calls++; res.on('close', closed.resolve); started.resolve(); });
  const bridgeOrigin = await listen(bridge); t.after(() => { bridge.closeAllConnections(); return new Promise(r => bridge.close(r)); });
  const { origin } = await lab(t, { loadClient: () => createBackendClient({ url: bridgeOrigin + '/webapps', token: 'synthetic' }) });
  const controller = new AbortController();
  const pending = fetch(origin + '/api/mcp/invoke', { method: 'POST', headers: headers(origin), signal: controller.signal, body: JSON.stringify(input) });
  const rejected = assert.rejects(pending, { name: 'AbortError' }); await deadline(started.promise); controller.abort(); await rejected; await deadline(closed.promise); assert.equal(calls, 1);
});
test('preview exposes no fabricated SDK or credentials when host configuration is absent', async t => {
  const { origin } = await lab(t, { preview: true, env: {} });
  const value = await (await fetch(origin + '/api/status', { headers: headers(origin) })).json(); assert.deepEqual(value.result, { mcp: false });
  assert.equal((await fetch(origin + '/__desktop/bridge.js')).status, 404);
  assert.equal((await fetch(origin + '/')).status, 200);
});
