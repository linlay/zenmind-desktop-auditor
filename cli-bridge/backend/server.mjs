import { createServer } from 'node:http'
import { createBackendClient, DesktopBridgeError } from './bridge.mjs'
import { createAuditor } from './audit.mjs'

const localHost = '127.0.0.1'
const localOrigin = /^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}$/u
let client

const audit = createAuditor(() => {
  const url = process.env.DESKTOP_ACTION_BRIDGE_URL
  const token = process.env.DESKTOP_ACTION_BRIDGE_TOKEN
  if (!url || !token) throw new DesktopBridgeError('backend.init', 'bridge_unavailable')
  client ??= createBackendClient({ url, token })
  return client.connector
})

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(JSON.stringify(body))
}

async function handle(req, res) {
  if (req.method === 'GET' && req.url === '/api/health') return send(res, 200, { ok: true })
  if (req.method === 'GET' && req.url === '/api/endpoint') {
    const gateway = `http://${req.headers['x-forwarded-host']}`
    if (!localOrigin.test(gateway) || req.headers['x-cli-audit'] !== '1') return send(res, 403, { error: 'local_only' })
    return send(res, 200, { port: req.socket.localPort })
  }

  const isCatalog = req.url === '/audit/catalog'
  const match = /^\/audit\/probe\/([a-z0-9][a-z0-9._-]{0,127})$/u.exec(req.url)
  if (!isCatalog && !match) return send(res, 404, { error: 'not_found' })

  // Desktop's gateway only routes /api; audit calls go directly to the loopback backend.
  // Reject proxied traffic as a second check if the route prefix is ever widened.
  const { origin, host } = req.headers
  if (req.socket.remoteAddress !== localHost || host !== `${localHost}:${req.socket.localPort}` ||
      req.headers['x-forwarded-host'] !== undefined || !localOrigin.test(origin)) {
    return send(res, 403, { error: 'local_only' })
  }
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Vary', 'Origin')
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Methods': isCatalog ? 'GET' : 'POST',
      'Access-Control-Allow-Headers': 'X-CLI-Audit', 'Cache-Control': 'no-store' })
    return res.end()
  }
  if (req.headers['x-cli-audit'] !== '1') return send(res, 403, { error: 'local_only' })
  if (isCatalog && req.method === 'GET') {
    const result = await audit.catalog()
    return send(res, result.list.error ? 502 : 200, result)
  }
  if (match && req.method === 'POST') {
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) {
      return send(res, 400, { error: 'unexpected_body' })
    }
    const { status, ...result } = await audit.probe(match[1])
    return send(res, status, result)
  }
  return send(res, 405, { error: 'method_not_allowed' })
}

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) send(res, 500, { error: 'audit_failed' })
    else res.end()
  })
})
server.listen(Number(process.env.PORT || 0), localHost)
