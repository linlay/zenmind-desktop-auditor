import { createServer } from 'node:http'
import { createBackendClient } from './backend-sdk.mjs'

const HOST = process.env.HOST || '127.0.0.1'
const PORT = Number(process.env.PORT || 3000)
const CONNECTOR_ID = 'regional_sales'
const COMPONENT = 'main'
const VALID_STATUS = ['confirmed', 'partial_shipped', 'shipped']

const bridgeUrl = process.env.DESKTOP_ACTION_BRIDGE_URL
const bridgeToken = process.env.DESKTOP_ACTION_BRIDGE_TOKEN
const client = bridgeUrl && bridgeToken
  ? createBackendClient({ url: bridgeUrl, token: bridgeToken })
  : null

class AppError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const QUERIES = {
  period: `SELECT MIN(order_date) AS min_date, MAX(order_date) AS max_date FROM sales_orders`,
  status: `SELECT status, COUNT(*) AS orders, SUM(total_cents) AS total_cents
           FROM sales_orders GROUP BY status ORDER BY orders DESC`,
  monthly: `SELECT strftime('%Y-%m', order_date) AS ym, COUNT(*) AS orders, SUM(total_cents) AS total_cents
            FROM sales_orders
            WHERE status IN ('confirmed','partial_shipped','shipped')
            GROUP BY ym ORDER BY ym`,
  targets: `SELECT month, target_cents FROM sales_targets ORDER BY month`,
  category: `SELECT c.name AS category, SUM(i.quantity) AS qty, SUM(i.net_cents) AS net_cents,
                    SUM(i.net_cents - i.quantity * i.unit_cost_cents) AS margin_cents
             FROM sales_order_items i
             JOIN sales_orders o ON o.id = i.order_id
             JOIN products p ON p.id = i.product_id
             JOIN product_categories c ON c.id = p.category_id
             WHERE o.status IN ('confirmed','partial_shipped','shipped')
             GROUP BY c.name ORDER BY net_cents DESC`,
  channel: `SELECT ch.name AS channel, COUNT(o.id) AS orders, SUM(o.total_cents) AS total_cents
            FROM sales_orders o
            JOIN sales_channels ch ON ch.id = o.channel_id
            WHERE o.status IN ('confirmed','partial_shipped','shipped')
            GROUP BY ch.name ORDER BY total_cents DESC`,
  customer: `SELECT cu.name AS customer, cu.segment AS segment, COUNT(o.id) AS orders,
                    SUM(o.total_cents) AS total_cents
             FROM sales_orders o
             JOIN customers cu ON cu.id = o.customer_id
             WHERE o.status IN ('confirmed','partial_shipped','shipped')
             GROUP BY cu.name, cu.segment ORDER BY total_cents DESC LIMIT 10`,
  returns: `SELECT r.status AS status, COUNT(DISTINCT r.id) AS returns, SUM(ri.amount_cents) AS amount_cents
            FROM sales_returns r
            JOIN sales_return_items ri ON ri.return_id = r.id
            GROUP BY r.status`,
  receivable: `WITH ret AS (
                 SELECT oi.order_id AS order_id, SUM(ri.amount_cents) AS ret_cents
                 FROM sales_return_items ri
                 JOIN sales_order_items oi ON oi.id = ri.order_item_id
                 JOIN sales_returns r ON r.id = ri.return_id
                 WHERE r.status = 'received'
                 GROUP BY oi.order_id
               ), alloc AS (
                 SELECT order_id, SUM(amount_cents) AS paid_cents
                 FROM payment_allocations GROUP BY order_id
               )
               SELECT COUNT(*) AS orders,
                      SUM(o.total_cents) AS order_cents,
                      SUM(COALESCE(ret.ret_cents, 0)) AS received_return_cents,
                      SUM(COALESCE(alloc.paid_cents, 0)) AS allocated_cents,
                      SUM(o.total_cents - COALESCE(ret.ret_cents, 0) - COALESCE(alloc.paid_cents, 0)) AS ar_cents
               FROM sales_orders o
               LEFT JOIN ret ON ret.order_id = o.id
               LEFT JOIN alloc ON alloc.order_id = o.id
               WHERE o.status IN ('confirmed','partial_shipped','shipped')`,
  inventory: `SELECT COUNT(*) AS rows_cnt, COUNT(DISTINCT warehouse_id) AS warehouses,
                     COUNT(DISTINCT product_id) AS products, SUM(on_hand) AS on_hand,
                     SUM(reserved) AS reserved, MIN(snapshot_date) AS snapshot_date
              FROM inventory_balances`,
  scope: `SELECT scope_type, employee_id FROM employee_scopes LIMIT 1`,
  org: `SELECT r.name AS region, c.name AS city
        FROM sales_orders o
        JOIN regions r ON r.id = o.region_id
        JOIN customers cu ON cu.id = o.customer_id
        JOIN cities c ON c.id = cu.city_id
        LIMIT 1`
}

function normalizeRows(rows, columns) {
  const names = Array.isArray(columns)
    ? columns.map(column => (typeof column === 'string' ? column : column?.name))
    : []
  return rows.map(row => {
    if (!Array.isArray(row)) return row
    return Object.fromEntries(row.map((value, index) => [names[index] ?? `c${index}`, value]))
  })
}

function pickRows(value) {
  if (!value || typeof value !== 'object') return null
  if (Array.isArray(value)) return normalizeRows(value, null)
  if (Array.isArray(value.rows)) return normalizeRows(value.rows, value.columns)
  if (value.structuredContent) return pickRows(value.structuredContent)
  if (value.result) return pickRows(value.result)
  return null
}

function toRows(mcp) {
  const candidates = []
  if (mcp?.structuredContent) candidates.push(mcp.structuredContent)
  const text = (Array.isArray(mcp?.content) ? mcp.content : [])
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('')
  if (text) {
    try {
      candidates.push(JSON.parse(text))
    } catch {
      // 非 JSON 文本由下方统一报错
    }
  }
  for (const candidate of candidates) {
    const rows = pickRows(candidate)
    if (rows) return rows
  }
  throw new AppError('invalid_response', '无法解析区域销售查询结果')
}

async function runQuery(sql) {
  if (!client) {
    throw new AppError('bridge_unavailable', '未在桌面端宿主中运行，无法访问区域销售连接器')
  }
  const { mcp } = await client.connector.invoke({
    connectorId: CONNECTOR_ID,
    adapter: 'mcp',
    component: COMPONENT,
    toolName: 'query',
    arguments: { sql }
  })
  if (mcp?.isError) {
    const detail = (Array.isArray(mcp.content) ? mcp.content : [])
      .filter(block => block?.type === 'text' && typeof block.text === 'string')
      .map(block => block.text)
      .join(' ')
      .slice(0, 300)
    console.error('[query] mcp error:', detail || JSON.stringify(mcp).slice(0, 300))
    throw new AppError('query_failed', `区域销售查询执行失败${detail ? `：${detail}` : ''}`)
  }
  return toRows(mcp)
}

const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const first = rows => (rows.length > 0 ? rows[0] : {})

async function buildReport() {
  const result = {}
  for (const [key, sql] of Object.entries(QUERIES)) {
    result[key] = await runQuery(sql)
  }

  const period = first(result.period)
  const scope = first(result.scope)
  const org = first(result.org)
  const receivable = first(result.receivable)
  const inventory = first(result.inventory)

  const validOrders = result.status.filter(row => VALID_STATUS.includes(row.status))
  const orderCount = validOrders.reduce((sum, row) => sum + num(row.orders), 0)
  const grossCents = validOrders.reduce((sum, row) => sum + num(row.total_cents), 0)
  const targetCents = result.targets.reduce((sum, row) => sum + num(row.target_cents), 0)
  const marginCents = result.category.reduce((sum, row) => sum + num(row.margin_cents), 0)
  const netCents = result.category.reduce((sum, row) => sum + num(row.net_cents), 0)
  const receivedReturnCents = result.returns
    .filter(row => row.status === 'received')
    .reduce((sum, row) => sum + num(row.amount_cents), 0)
  const allocatedCents = num(receivable.allocated_cents)
  const arCents = num(receivable.ar_cents)

  const actualByMonth = new Map(result.monthly.map(row => [row.ym, row]))
  const months = result.targets.map(row => {
    const actual = actualByMonth.get(row.month)
    const actualCents = num(actual?.total_cents)
    const target = num(row.target_cents)
    return {
      month: row.month,
      targetCents: target,
      actualCents,
      orders: num(actual?.orders),
      attainPct: target > 0 ? (100 * actualCents) / target : null
    }
  })

  const categories = result.category.map(row => {
    const net = num(row.net_cents)
    const margin = num(row.margin_cents)
    return {
      category: row.category,
      qty: num(row.qty),
      netCents: net,
      marginCents: margin,
      marginPct: net > 0 ? (100 * margin) / net : null,
      sharePct: netCents > 0 ? (100 * net) / netCents : null
    }
  })

  return {
    generatedAt: new Date().toISOString(),
    scope: {
      scopeType: scope.scope_type ?? null,
      employeeId: scope.employee_id ?? null,
      region: org.region ?? null,
      city: org.city ?? null
    },
    period: { minDate: period.min_date ?? null, maxDate: period.max_date ?? null },
    overview: {
      orderCount,
      grossCents,
      targetCents,
      attainPct: targetCents > 0 ? (100 * grossCents) / targetCents : null,
      marginCents,
      marginPct: netCents > 0 ? (100 * marginCents) / netCents : null,
      receivedReturnCents,
      allocatedCents,
      collectPct: grossCents > 0 ? (100 * allocatedCents) / grossCents : null,
      arCents
    },
    statusBreakdown: result.status.map(row => ({
      status: row.status,
      orders: num(row.orders),
      totalCents: num(row.total_cents),
      counted: VALID_STATUS.includes(row.status)
    })),
    months,
    categories,
    channels: result.channel.map(row => ({
      channel: row.channel,
      orders: num(row.orders),
      totalCents: num(row.total_cents),
      sharePct: grossCents > 0 ? (100 * num(row.total_cents)) / grossCents : null
    })),
    customers: result.customer.map(row => ({
      customer: row.customer,
      segment: row.segment,
      orders: num(row.orders),
      totalCents: num(row.total_cents),
      sharePct: grossCents > 0 ? (100 * num(row.total_cents)) / grossCents : null
    })),
    returns: result.returns.map(row => ({
      status: row.status,
      returns: num(row.returns),
      amountCents: num(row.amount_cents),
      reducesSales: row.status === 'received'
    })),
    inventory: {
      snapshotDate: inventory.snapshot_date ?? null,
      warehouses: num(inventory.warehouses),
      products: num(inventory.products),
      onHand: num(inventory.on_hand),
      reserved: num(inventory.reserved)
    }
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  })
  res.end(body)
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  if (req.method !== 'GET') return sendJson(res, 405, { error: { code: 'method_not_allowed', message: '仅支持 GET' } })

  if (url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, bridge: Boolean(client) })
  }

  if (url.pathname === '/api/report') {
    try {
      return sendJson(res, 200, await buildReport())
    } catch (error) {
      const code = error?.code || 'report_failed'
      const authRequired = code === 'connector_auth_required' || code === 'connector_auth_expired'
      const status = authRequired ? 401 : code === 'bridge_unavailable' ? 503 : 502
      console.error('[report]', code, error?.message)
      return sendJson(res, status, { error: { code, message: error?.message || '报告生成失败' } })
    }
  }

  return sendJson(res, 404, { error: { code: 'not_found', message: '接口不存在' } })
})

server.listen(PORT, HOST, () => {
  console.log(`regional-sales-report listening on ${HOST}:${PORT} (bridge: ${Boolean(client)})`)
})

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 3000).unref()
  })
}
