import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { runCli, validate } from './runner.mjs';
import { diagnostics } from './cases.mjs';
import { readProvider, publicProvider, saveProvider, initializePlatform } from './resources.mjs';

const MAX_BODY = 14 * 1024 * 1024;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
function json(res, status, body) {
  if (!res.destroyed && !res.writableEnded) res.writeHead(status, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

function sameOrigin(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (typeof host !== 'string' || !/^(?:127\.0\.0\.1|localhost):[0-9]{1,5}$/u.test(host)) return false;
  return req.headers.origin === 'http://' + host && req.headers['x-agent-cli-lab'] === '1' &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin');
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw Object.assign(Error('body_too_large'), { status: 413 });
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}

export function createLabServer({ env, tmpRoot, runtimeDir, version }) {
  const jobs = new Map();
  const chats = new Map();
  let stopping = false, providerBusy = false;
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/api/health') return json(res, 200, { ok: true });
    if (req.method === 'GET' && req.url === '/api/info') return json(res, 200, { version });
    if (req.method !== 'POST' || !['/api/cli/run', '/api/cli/cancel', '/api/cli/cases', '/api/provider/read', '/api/provider/save'].includes(req.url)) return json(res, 404, { failure: 'not_found' });
    if (!sameOrigin(req)) return json(res, 403, { failure: 'origin_forbidden' });
    if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
      return json(res, 415, { failure: 'invalid_content_type' });
    }
    if (stopping) return json(res, 503, { failure: 'backend_stopping' });
    try {
      if (req.url === '/api/cli/cases') {
        req.resume();
        return json(res, 200, { cases: diagnostics });
      }
      if (req.url === '/api/provider/read') {
        req.resume();
        return json(res, 200, { ...publicProvider(await readProvider(runtimeDir)), runtimeDir });
      }
      if (req.url === '/api/provider/save') {
        if (jobs.size || providerBusy) return json(res, 409, { failure: 'cli_busy' });
        providerBusy = true;
        try { return json(res, 200, await saveProvider(runtimeDir, await readBody(req, 12 * 1024))); }
        finally { providerBusy = false; }
      }
      const cancellation = req.url === '/api/cli/cancel';
      const request = await readBody(req, cancellation ? 1024 : MAX_BODY);
      if (cancellation) {
        const job = jobs.get(request?.id);
        if (!job || job.host !== req.headers.origin) return json(res, 404, { failure: 'job_not_found' });
        job.cancel('cancelled');
        return json(res, 200, { ok: true });
      }
      const input = validate(request);
      if ((input.chatId && chats.get(input.chatId) !== input.agentKey) ||
          input.options?.references?.some(ref => ref.type === 'chat' && chats.get(ref.id) !== input.agentKey)) return json(res, 403, { failure: 'chat_not_owned' });
      if (jobs.size || providerBusy) return json(res, 409, { failure: 'cli_busy' });
      if (res.destroyed || stopping) return json(res, 503, { failure: 'backend_stopping' });
      const controller = new AbortController();
      const cancel = reason => controller.abort(reason);
      const job = { cancel, host: req.headers.origin, done: null };
      jobs.set(input.id, job);
      res.on('close', () => { if (!res.writableFinished) cancel('cancelled'); });
      const timer = setTimeout(() => cancel('cli_timeout'), 312_000);
      timer.unref();
      try {
        res.writeHead(200, { ...headers, 'Content-Type': 'application/x-ndjson' });
        res.flushHeaders();
        const emit = value => {
          if (res.destroyed || res.writableEnded) return;
          if (res.writableLength > 12 * 1024 * 1024) { cancel('output_too_large'); return; }
          res.write(JSON.stringify(value) + '\n');
        };
        job.done = readProvider(runtimeDir).then(({ apiKey }) => runCli(input, {
          env, tmpRoot, runtimeDir, providerSecret: apiKey, signal: controller.signal, cancel, emit
        }));
        const result = await job.done;
        if (input.operation === 'query' && (result.ok || result.failure === 'awaiting') &&
            result.result?.chatId && result.result.chatId === result.identity.chatId &&
            result.result.agentKey === input.agentKey) {
          chats.set(result.identity.chatId, input.agentKey);
        }
        if (input.operation === 'list' && result.ok && result.result.length === 0) result.setupDirectory = runtimeDir;
        emit(result);
        res.end();
      } finally {
        clearTimeout(timer);
        jobs.delete(input.id);
      }
    } catch (error) {
      if (res.headersSent) { res.destroy(); return; }
      json(res, error.status || 400, { failure: error.code || (error.status === 413 ? 'body_too_large' : 'invalid_arguments') });
    }
  });
  async function stop() {
    stopping = true;
    const closed = new Promise(resolve => server.close(resolve));
    for (const job of jobs.values()) job.cancel('backend_stopping');
    await Promise.allSettled(Array.from(jobs.values(), job => job.done));
    server.closeAllConnections();
    await closed;
  }
  return { server, stop };
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  if (!process.env.WEBAPP_STATE_DIR || !process.env.WEBAPP_DATA_DIR || !process.env.PORT) throw Error('Desktop WebApp launcher required.');
  const tmpRoot = path.join(process.env.WEBAPP_STATE_DIR, 'agent-cli-tmp');
  const runtimeDir = path.join(process.env.WEBAPP_DATA_DIR, 'platform-cli');
  // The host owns the single backend instance and clears its old children before relaunch.
  await rm(tmpRoot, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  await mkdir(tmpRoot, { recursive: true, mode: 0o700 });
  const manifestPath = process.env.WEBAPP_MANIFEST_PATH || path.resolve(path.dirname(process.argv[1]), '../webapp.json');
  const packageRoot = path.dirname(manifestPath);
  const { version } = JSON.parse(await readFile(manifestPath, 'utf8'));
  await initializePlatform(path.join(packageRoot, 'platform'), runtimeDir);
  const { server, stop } = createLabServer({ env: process.env, tmpRoot, runtimeDir, version });
  server.listen(Number(process.env.PORT), '127.0.0.1');
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { void stop().finally(() => rm(tmpRoot, { recursive: true, force: true })); });
  }
}
