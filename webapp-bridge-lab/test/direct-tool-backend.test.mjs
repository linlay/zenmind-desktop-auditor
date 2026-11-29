import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createLabServer } from '../backend/server.mjs';
import { bundlePath, deadline, deferred, headers, listen } from './helpers.mjs';

const imageTool = { toolName: 'image_generate', arguments: { prompt: '街景', size: '1024x1024' } };
const visionTool = { toolName: 'vision_recognize', arguments: { mode: 'ocr' } };
const speechTool = { toolName: 'speech_generate', arguments: { text: '你好', format: 'wav' } };
const imageBytes = Buffer.from([137, 80, 78, 71, 0, 255]);
const audioBytes = Buffer.from([82, 73, 70, 70, 0, 255]);
const imageFile = new Blob([imageBytes], { type: 'image/png' });

function form(input, { image, allow = 'true' } = {}) {
  const data = new FormData();
  data.set('input', JSON.stringify(input));
  data.set('allowSideEffects', allow);
  if (image) data.set('image', image, 'fixture.png');
  return data;
}

async function lab(t, loadClient) {
  const server = createLabServer({ loadClient });
  t.after(() => server.closeLab());
  const origin = await listen(server);
  const invoke = (body, { signal, ...extraHeaders } = {}) => fetch(origin + '/api/backend-tool', {
    method: 'POST', headers: { Origin: origin, 'X-Bridge-Lab': '1', ...extraHeaders }, body, signal
  });
  const call = action => fetch(origin + '/api/backend-call', {
    method: 'POST', headers: headers(origin), body: JSON.stringify({ action, args: {}, allowSideEffects: true })
  });
  return { invoke, call, origin };
}

async function sdk(t, simulate) {
  const { createBackendClient } = await import(pathToFileURL(path.join(await bundlePath(), 'backend/bridge.mjs')));
  const upstream = http.createServer(simulate);
  t.after(() => {
    upstream.closeAllConnections();
    return new Promise(resolve => upstream.close(resolve));
  });
  const origin = await listen(upstream);
  return createBackendClient({ url: origin + '/webapps', token: 'synthetic-tool-token' });
}

test('managed endpoint lists configured tools and forwards only the expected JSON and binary through the copied SDK', async t => {
  const calls = [];
  const client = await sdk(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const type = req.headers['content-type'];
    let input, image;
    if (type.startsWith('multipart/form-data')) {
      const data = await new Response(bytes, { headers: { 'Content-Type': type } }).formData();
      input = JSON.parse(data.get('request'));
      image = Buffer.from(await data.get('image').arrayBuffer());
    } else input = JSON.parse(bytes);
    calls.push({ url: req.url, token: req.headers.authorization, input, image });
    if (input.toolName === 'image_generate' || input.toolName === 'speech_generate') {
      const isImage = input.toolName === 'image_generate';
      res.writeHead(200, { 'Content-Type': isImage ? 'image/png' : 'audio/wav', 'X-Tool-Call-Id': isImage ? 'image-1' : 'speech-1' });
      return res.end(isImage ? imageBytes : audioBytes);
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const payload = input.toolName === 'vision_recognize'
      ? { callId: 'vision-1', text: '测试文字', truncated: true }
      : { ok: true, result: { items: [{ toolName: 'image_generate', options: { sizes: ['1024x1024'] } }] } };
    res.end(JSON.stringify(payload));
  });
  const { invoke, call } = await lab(t, () => client);
  const list = await call('tool.list').then(response => response.json());
  assert.deepEqual(list.result.items, [{ toolName: 'image_generate', options: { sizes: ['1024x1024'] } }]);
  assert.equal((await call('tool.invoke')).status, 403);

  const vision = await invoke(form(visionTool, { image: imageFile })).then(response => response.json());
  assert.deepEqual(vision, { ok: true, result: { callId: 'vision-1', text: '测试文字', truncated: true } });
  for (const [input, type, callId, bytes] of [
    [imageTool, 'image/png', 'image-1', imageBytes], [speechTool, 'audio/wav', 'speech-1', audioBytes]
  ]) {
    const response = await invoke(form(input));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), type);
    assert.equal(response.headers.get('x-bridge-lab-call-id'), callId);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  }
  assert.deepEqual(calls.map(row => row.input), [{ action: 'tool.list', args: {} }, visionTool, imageTool, speechTool]);
  assert.deepEqual(calls.map(row => row.url), ['/webapps/actions/call', ...Array(3).fill('/webapps/tools/invoke')]);
  assert.ok(calls.every(row => row.token === 'Bearer synthetic-tool-token'));
  assert.deepEqual(calls[1].image, imageBytes);
});

test('managed invocation requires a local manual call, named fields and bounded multipart bytes before the SDK loads', async t => {
  let loaded = 0;
  const { invoke, origin } = await lab(t, () => { loaded++; return {}; });
  async function rejects(response, status, code) {
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  }
  await rejects(await invoke(form(imageTool), { Origin: 'http://localhost' }), 403, 'origin_forbidden');
  await rejects(await invoke(form(imageTool), { 'X-Bridge-Lab': '' }), 403, 'lab_header_required');
  await rejects(await invoke(form(imageTool, { allow: 'false' })), 403, 'manual_only');
  await rejects(await invoke(JSON.stringify(imageTool), { 'Content-Type': 'application/json' }), 415, 'content_type');
  await rejects(await invoke(form({ ...imageTool, toolName: 'constructor' })), 400, 'invalid_arguments');
  await rejects(await invoke(form(visionTool)), 400, 'invalid_arguments');
  await rejects(await invoke(form(imageTool, { image: imageFile })), 400, 'invalid_arguments');
  const duplicate = form(imageTool);
  duplicate.append('input', JSON.stringify(speechTool));
  await rejects(await invoke(duplicate), 400, 'invalid_arguments');
  await rejects(await invoke(form({ ...imageTool, arguments: { prompt: 'x'.repeat(64 * 1024) } })), 413, 'payload_too_large');
  const overImage = new Blob([new Uint8Array(16 * 1024 * 1024 + 1)], { type: 'image/png' });
  await rejects(await invoke(form(visionTool, { image: overImage })), 413, 'payload_too_large');
  // Real HTTP chunked transfer: no Content-Length to rely on, and no complete form to parse.
  const chunked = await fetch(origin + '/api/backend-tool', {
    method: 'POST', headers: { ...headers(origin), 'Content-Type': 'multipart/form-data; boundary=fixture' }, duplex: 'half',
    body: (async function* () {
      const chunk = new Uint8Array(1024 * 1024);
      for (let i = 0; i < 17; i++) yield chunk;
    })()
  });
  await rejects(chunked, 413, 'payload_too_large');
  assert.equal(loaded, 0);
});

test('managed tool errors preserve a validated callId and stable code without copying provider details', async t => {
  let id = 'failed-1';
  const client = await sdk(t, async (req, res) => {
    for await (const chunk of req) { /* drain */ }
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: { code: 'provider_failed', message: 'secret value', details: { callId: id, token: 'secret credential' } } }));
  });
  const { invoke } = await lab(t, () => client);
  const error = await invoke(form(imageTool)).then(response => response.json()).then(payload => payload.error);
  assert.equal(error.code, 'provider_failed');
  assert.deepEqual(error.details, { callId: 'failed-1' });
  assert.doesNotMatch(JSON.stringify(error), /secret/);
  id = 'unsafe\r\nheader';
  const invalid = await invoke(form(imageTool)).then(response => response.json()).then(payload => payload.error);
  assert.equal(invalid.code, 'provider_failed');
  assert.equal(invalid.details, undefined);
});

test('cancelling a managed tool call aborts the copied SDK request', async t => {
  const started = deferred(), disconnected = deferred();
  const client = await sdk(t, async (req, res) => {
    for await (const chunk of req) { /* drain */ }
    res.once('close', disconnected.resolve);
    started.resolve();
  });
  const { invoke } = await lab(t, () => client);
  const controller = new AbortController();
  const rejection = assert.rejects(invoke(form(imageTool), { signal: controller.signal }), { name: 'AbortError' });
  await deadline(started.promise);
  controller.abort();
  await rejection;
  await deadline(disconnected.promise);
});
