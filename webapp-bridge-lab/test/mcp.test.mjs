import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { catalog, menuBridgeInfo } from '../frontend/catalog.mjs';
import { referenceFor } from '../frontend/bridge-reference.mjs';
import { BACKEND_METHODS, WRITES, validateMcpInput, validateResult } from '../frontend/workflow.mjs';
import { resultStatus, errorStatus, runSuite } from '../frontend/suite.mjs';
import { createLabServer } from '../backend/server.mjs';
import { bundlePath, listen, headers, deferred, deadline } from './helpers.mjs';

const input = { url: 'https://mcp.example.test/mcp', toolName: 'search', arguments: { query: 'hello' }, auth: 'sso' };
const result = { mcp: { content: [{ type: 'text', text: 'found' }], structuredContent: { matches: 1 }, isError: false } };

test('remote MCP is a manual dual-channel card with independent URL/auth reference and empty defaults', async () => {
  const def = catalog.find(item => item.path === 'mcp.invoke');
  assert.equal(def.group, 'connector'); assert.equal(def.mode, 'manual');
  assert.equal(def.args.url, ''); assert.equal(def.args.toolName, '');
  assert.equal(BACKEND_METHODS.has(def.path), true); assert.equal(WRITES.has(def.path), true);
  for (const group of ['connector', 'backend']) {
    const ref = referenceFor(menuBridgeInfo(group).find(item => item.path === def.path));
    assert.deepEqual(ref.parameters.filter(p => p.requirement === '必填').map(p => p.name), ['url', 'toolName', 'arguments']);
    assert.equal(ref.parameters.find(p => p.name === 'auth').defaultValue, 'sso');
    assert.equal(ref.parameters.find(p => p.name === 'signal').type, 'AbortSignal');
    assert.match(ref.parameters.find(p => p.name === 'toolName').description, /无需 connector.describe/);
    assert.match(ref.output, /isError:true/);
  }
  const suite = await runSuite({ probes: {}, call: async (_scope, method) => {
    assert.notEqual(method, 'mcp.invoke'); throw Object.assign(Error('fixture unavailable'), { code: 'unavailable' });
  } });
  assert.equal(suite.checks.filter(c => c.method === 'mcp.invoke' && c.status === 'manual' && !c.executed).length, 2);
});

test('MCP inputs require a real HTTP endpoint, tool and object without credential overrides', () => {
  assert.equal(validateMcpInput(input), input);
  assert.doesNotThrow(() => validateMcpInput({ ...input, url: 'http://127.0.0.1:1234/mcp', auth: 'none' }));
  assert.doesNotThrow(() => validateMcpInput({ url: input.url, toolName: 'search', arguments: {} }));
  for (const invalid of [{ ...input, url: '' }, { ...input, toolName: '' }, { ...input, arguments: [] },
    { ...input, arguments: null }, { ...input, auth: 'custom' }, { ...input, url: 'file:///tmp/mcp' },
    { ...input, url: 'http://example.test/mcp' }, { ...input, url: 'https://user:pass@example.test' },
    { ...input, url: 'https://example.test/mcp#fragment' }, { ...input, headers: {} }, { ...input, token: 'secret' }]) {
    assert.throws(() => validateMcpInput(invalid), { code: 'invalid_args' });
  }
});

test('MCP native results need no connector or CLI identity; business and cancellation errors stay distinct', () => {
  validateResult('mcp.invoke', result, input);
  assert.equal(resultStatus('mcp.invoke', result), 'passed');
  const failed = { mcp: { content: [], isError: true } };
  validateResult('mcp.invoke', failed, input);
  assert.equal(resultStatus('mcp.invoke', failed), 'business-failed');
  for (const bad of [{}, { exitCode: 0 }, { mcp: [] }, { mcp: {} }, { mcp: { content: [], isError: 'true' } }]) assert.throws(() => validateResult('mcp.invoke', bad, input), { code: 'invalid_response' });
  assert.equal(errorStatus({ code: 'sso_identity_unavailable' }), 'blocked');
  assert.equal(errorStatus({ code: 'mcp_canceled' }), 'cancelled');
  assert.equal(errorStatus({ code: 'mcp_outcome_unknown' }), 'failed');
});

test('actual packaged backend SDK invokes MCP only after manual opt-in and preserves results/errors without retries', async t => {
  const { createBackendClient } = await import(pathToFileURL(path.join(await bundlePath(), 'backend/bridge.mjs')));
  const calls = []; let rejectSSO = false;
  const bridge = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks)); calls.push(request);
    assert.equal(req.url, '/webapps/actions/call'); assert.equal(req.headers.authorization, 'Bearer synthetic-lab-token');
    assert.deepEqual(request, { action: 'mcp.invoke', args: input });
    res.writeHead(rejectSSO ? 400 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(rejectSSO ? { ok: false, error: { code: 'sso_identity_unavailable', message: 'private diagnostic' } } : { ok: true, result }));
  });
  const bridgeOrigin = await listen(bridge);
  t.after(() => { bridge.closeAllConnections(); return new Promise(resolve => bridge.close(resolve)); });
  const lab = createLabServer({ loadClient: () => createBackendClient({ url: bridgeOrigin + '/webapps', token: 'synthetic-lab-token' }) });
  const origin = await listen(lab); t.after(() => lab.closeLab());
  const call = allowSideEffects => fetch(origin + '/api/backend-call', { method: 'POST', headers: headers(origin), body: JSON.stringify({ action: 'mcp.invoke', args: input, allowSideEffects }) }).then(r => r.json());
  assert.equal((await call(false)).error.code, 'manual_only'); assert.equal(calls.length, 0);
  assert.deepEqual((await call(true)).result, result); assert.equal(calls.length, 1);
  rejectSSO = true;
  const failed = await call(true);
  assert.equal(failed.error.code, 'sso_identity_unavailable'); assert.equal(calls.length, 2);
  assert.equal(JSON.stringify(failed).includes('private diagnostic'), false);
});

test('backend MCP cancellation disconnects the real SDK request without replay', async t => {
  const { createBackendClient } = await import(pathToFileURL(path.join(await bundlePath(), 'backend/bridge.mjs')));
  const started = deferred(), closed = deferred(); let count = 0;
  const bridge = http.createServer(async (req, res) => {
    for await (const chunk of req) { /* drain */ }
    count++; res.on('close', closed.resolve); started.resolve();
  });
  const bridgeOrigin = await listen(bridge);
  t.after(() => { bridge.closeAllConnections(); return new Promise(resolve => bridge.close(resolve)); });
  const lab = createLabServer({ loadClient: () => createBackendClient({ url: bridgeOrigin + '/webapps', token: 'synthetic' }) });
  const origin = await listen(lab); t.after(() => lab.closeLab());
  const controller = new AbortController();
  const pending = fetch(origin + '/api/backend-call', { method: 'POST', headers: headers(origin), signal: controller.signal, body: JSON.stringify({ action: 'mcp.invoke', args: input, allowSideEffects: true }) });
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  await deadline(started.promise); controller.abort(); await rejected; await deadline(closed.promise);
  assert.equal(count, 1);
});
