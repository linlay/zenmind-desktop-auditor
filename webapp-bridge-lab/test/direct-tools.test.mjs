import test from 'node:test';
import assert from 'node:assert/strict';
import { invokeBackendTool, toolInputProblem, toolRequestSummary } from '../frontend/direct-tools.mjs';
import { validateResult } from '../frontend/workflow.mjs';
import { runSuite } from '../frontend/suite.mjs';

const catalog = {
  items: [{ toolName: 'vision_recognize', label: 'Recognize image', description: 'Extract visible text.', options: { modes: ['ocr'] } }]
};

test('tool catalog and recognition require actual options and preserve file metadata without file bytes', () => {
  assert.doesNotThrow(() => validateResult('tool.list', catalog));
  assert.doesNotThrow(() => validateResult('tool.list', { items: [] }));
  assert.throws(() => validateResult('tool.list', { items: [{ ...catalog.items[0], options: { modes: 'ocr' } }] }), { code: 'invalid_response' });
  assert.match(toolInputProblem({ toolName: '', arguments: {} }, undefined), /tool.list/);

  const image = new File(['fixture'], 'private.png', { type: 'image/png' });
  const input = { toolName: 'vision_recognize', arguments: { mode: 'ocr', image } };
  assert.equal(toolInputProblem(input, catalog), '');
  assert.match(toolInputProblem({ ...input, arguments: { ...input.arguments, mode: 'describe' } }, catalog), /可用选项/);
  assert.deepEqual(toolRequestSummary(input), {
    toolName: 'vision_recognize', arguments: { mode: 'ocr', image: { byteLength: 7, mimeType: 'image/png' } }
  });
  assert.throws(() => validateResult('tool.invoke', { callId: 'tool-test', text: 'sample', truncated: 'yes' }, input), { code: 'invalid_response' });
});

test('backend tool transport sends image bytes and decodes text, media and typed failures', async context => {
  const control = new AbortController();
  const input = {
    toolName: 'vision_recognize',
    arguments: { image: new File(['fixture'], 'fixture.png', { type: 'image/png' }), mode: 'ocr' }
  };
  const fetch = context.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, '/api/backend-tool');
    assert.equal(request.signal, control.signal);
    assert.equal(request.headers['X-Bridge-Lab'], '1');
    assert.equal(request.body.get('allowSideEffects'), 'true');
    assert.deepEqual(JSON.parse(request.body.get('input')), { toolName: 'vision_recognize', arguments: { mode: 'ocr' } });
    assert.equal(await request.body.get('image').text(), 'fixture');
    return Response.json({ ok: true, result: { callId: 'tool-test', text: 'observed text', truncated: true } });
  });
  const options = { signal: control.signal, allowSideEffects: true };
  const recognition = await invokeBackendTool(input, options);
  assert.deepEqual(recognition, { callId: 'tool-test', text: 'observed text', truncated: true });
  assert.doesNotThrow(() => validateResult('tool.invoke', recognition, input));

  fetch.mock.mockImplementationOnce(async () => new Response('audio bytes', {
    headers: { 'Content-Type': 'audio/wav', 'x-bridge-lab-call-id': 'speech-test' }
  }));
  const speech = { toolName: 'speech_generate', arguments: { text: 'Bridge Lab' } };
  const media = await invokeBackendTool(speech, options);
  assert.equal(media.callId, 'speech-test');
  assert.equal(media.audio.type, 'audio/wav');
  assert.equal(await media.audio.text(), 'audio bytes');
  assert.doesNotThrow(() => validateResult('tool.invoke', media, speech));

  fetch.mock.mockImplementationOnce(async () => Response.json({
    ok: false, error: { code: 'tool_unavailable', details: { callId: 'unavailable-test' } }
  }, { status: 503 }));
  await assert.rejects(invokeBackendTool(speech, options), { code: 'tool_unavailable', details: { callId: 'unavailable-test' } });
});

test('only the list runs in an automatic self-check on each channel', async () => {
  const calls = [];
  const suite = await runSuite({ probes: {}, call: async (channel, path) => {
    if (path.startsWith('tool.')) calls.push([channel, path]);
    return { items: [] };
  } });
  assert.deepEqual(calls, [['page', 'tool.list'], ['backend', 'tool.list']]);
  assert.deepEqual(suite.checks.filter(check => check.method === 'tool.invoke').map(check => [check.scope, check.status, check.executed]),
    [['page', 'manual', false], ['backend', 'manual', false]]);
});
