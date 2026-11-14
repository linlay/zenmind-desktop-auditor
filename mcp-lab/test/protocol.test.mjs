import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRequest, validateRequest, validateResult, failure } from '../frontend/protocol.mjs';
const input = { url: 'https://example.test/mcp', toolName: 'search', arguments: { query: '测试', count: 2 }, auth: 'sso' };
test('request maps URL/tool/JSON directly without connector installation or implicit credentials', () => {
  assert.deepEqual(parseRequest({ url: ' ' + input.url + ' ', toolName: ' search ', auth: 'sso', argumentsText: '{"query":"测试","count":2}' }), input);
  assert.doesNotThrow(() => validateRequest({ ...input, url: 'http://127.0.0.1:1234/mcp', auth: 'none' }));
  assert.doesNotThrow(() => validateRequest({ url: input.url, toolName: 'search', arguments: {} }));
  for (const extra of [{ url: '' }, { url: 'http://example.test' }, { url: 'file:///tmp/tool' }, { url: 'https://u:p@example.test' }, { url: 'https://example.test/#x' }, { toolName: '' }, { arguments: [] }, { arguments: null }, { auth: null }, { headers: {} }, { token: 'secret' }, { subject: 'owner' }]) assert.throws(() => validateRequest({ ...input, ...extra }), { code: 'invalid_arguments' });
  assert.throws(() => parseRequest({ url: input.url, toolName: input.toolName, auth: 'sso', argumentsText: '{bad' }), { code: 'invalid_arguments' });
});
test('native results preserve content and business failures without a CLI exit code', () => {
  const value = { mcp: { content: [{ type: 'text', text: '<script>unsafe()</script>' }], structuredContent: { total: 1 }, isError: true } };
  assert.equal(validateResult(value), value);
  for (const bad of [{}, { exitCode: 0 }, { mcp: [] }, { mcp: {} }, { mcp: { content: [], isError: 1 } }]) assert.throws(() => validateResult(bad), { code: 'invalid_response' });
  assert.equal(failure({ code: 'sso_identity_unavailable' }).state, 'failed');
  for (const code of ['mcp_timeout', 'mcp_outcome_unknown']) assert.equal(failure({ code }).state, 'unknown');
  assert.equal(failure({ code: 'mcp_canceled' }).state, 'cancelled');
  assert.match(failure(Error('aborted'), true).message, /远端操作可能已经发生/);
});
