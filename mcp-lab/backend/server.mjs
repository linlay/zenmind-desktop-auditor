import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateRequest, validateResult } from '../frontend/protocol.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (code, message, status = 400) => Object.assign(Error(message), { code, status });
function json(res, status, data) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data));
}
function localAuthority(value) {
  if (typeof value !== 'string' || !value || /[\s,/@?#]/.test(value)) return false;
  try { const url = new URL('http://' + value); return ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.host === value.toLowerCase(); } catch { return false; }
}
function authorize(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!localAuthority(host) || (req.headers['x-forwarded-proto'] && req.headers['x-forwarded-proto'] !== 'http')) throw fail('local_only', '仅接受本机应用访问。', 403);
  if (req.headers['x-mcp-lab'] !== '1') throw fail('forbidden', '缺少应用请求标识。', 403);
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') throw fail('forbidden', '不接受跨站请求。', 403);
  if (req.method !== 'GET' && !req.headers.origin) throw fail('origin_required', '请求需要精确同源 Origin。', 403);
  if (req.headers.origin) {
    let url; try { url = new URL(req.headers.origin); } catch { throw fail('forbidden', 'Origin 非法。', 403); }
    if (url.origin !== req.headers.origin || url.protocol !== 'http:' || url.host.toLowerCase() !== host.toLowerCase()) throw fail('forbidden', '不接受跨源请求。', 403);
  }
}
async function readRequest(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw fail('content_type', '请求需要 JSON。', 415);
  const chunks = []; let size = 0;
  if (Number(req.headers['content-length']) > 262144) { req.resume(); throw fail('request_too_large', '请求超过 256 KiB。', 413); }
  for await (const chunk of req.iterator({ destroyOnReturn: false })) { size += chunk.length; if (size > 262144) { req.resume(); throw fail('request_too_large', '请求超过 256 KiB。', 413); } chunks.push(chunk); }
  let input; try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw fail('invalid_arguments', '请求不是合法 JSON。'); }
  return validateRequest(input);
}
export function createMcpLabServer({ env = process.env, loadClient, preview = false, frontendRoot = path.join(root, 'frontend') } = {}) {
  let pendingClient;
  const client = () => {
    if (!pendingClient) pendingClient = Promise.resolve().then(async () => {
      if (loadClient) return loadClient();
      if (!env.DESKTOP_ACTION_BRIDGE_URL || !env.DESKTOP_ACTION_BRIDGE_TOKEN) throw fail('bridge_unavailable', '没有宿主注入的后端配置。', 503);
      const { createBackendClient } = await import('./bridge.mjs');
      return createBackendClient({ url: env.DESKTOP_ACTION_BRIDGE_URL, token: env.DESKTOP_ACTION_BRIDGE_TOKEN });
    }).catch(error => { pendingClient = undefined; throw error; });
    return pendingClient;
  };
  const server = http.createServer(async (req, res) => {
    const controller = new AbortController(); const abort = () => controller.abort(); let timer;
    req.once('aborted', abort); res.once('close', abort);
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/api/health' && req.method === 'GET') return json(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/')) {
        authorize(req);
        if (url.search) throw fail('invalid_arguments', '接口不接受查询参数。');
        if (url.pathname === '/api/status' && req.method === 'GET') {
          let supported = false; try { supported = typeof (await client())?.mcp?.invoke === 'function'; } catch { /* Do not expose environment or credentials. */ }
          return json(res, 200, { ok: true, result: { mcp: supported } });
        }
        if (url.pathname !== '/api/mcp/invoke') throw fail('not_found', '没有此接口。', 404);
        if (req.method !== 'POST') throw fail('method_not_allowed', '请使用 POST。', 405);
        const input = await readRequest(req); const sdk = await client();
        if (typeof sdk?.mcp?.invoke !== 'function') throw fail('sdk_unavailable', '宿主未提供 mcp.invoke。', 409);
        timer = setTimeout(abort, 35000); timer.unref(); controller.signal.throwIfAborted();
        const result = validateResult(await sdk.mcp.invoke(input, { signal: controller.signal }));
        controller.signal.throwIfAborted();
        if (Buffer.byteLength(JSON.stringify(result)) > 1024 * 1024 + 4096) throw fail('mcp_result_too_large', '结果超过显示上限。', 413);
        return json(res, 200, { ok: true, result });
      }
      if (preview && req.method === 'GET') {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (!['index.html', 'app.mjs', 'styles.css', 'protocol.mjs', 'icon.svg'].includes(file)) throw fail('not_found', '没有此文件。', 404);
        const bytes = await readFile(path.join(frontendRoot, file));
        const types = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
        res.writeHead(200, { 'Content-Type': types[path.extname(file)], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
        return res.end(bytes);
      }
      throw fail('not_found', '没有此接口。', 404);
    } catch (error) {
      const code = controller.signal.aborted ? 'mcp_canceled' : typeof error.code === 'string' && /^[a-z][a-z_]{0,79}$/.test(error.code) ? error.code : 'mcp_unavailable';
      // The upstream message may include service URLs or credentials; expose only a stable code.
      json(res, error.status || 400, { ok: false, error: { code, message: 'MCP 请求失败（' + code + '）。' } });
    } finally { clearTimeout(timer); req.off('aborted', abort); res.off('close', abort); }
  });
  const sockets = new Set(); server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  server.closeLab = async () => { for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); };
  server.headersTimeout = 10000; server.requestTimeout = 15000;
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1'; if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw Error('MCP Lab requires loopback HOST.');
  const server = createMcpLabServer(); server.listen(Number(process.env.PORT || 0), host, () => console.log('MCP Lab backend ready'));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void server.closeLab());
}
