import { DesktopBridgeError } from './bridge.mjs'

const connectorIdPattern = /^[a-z0-9][a-z0-9._-]{0,127}$/u
const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/u
const elapsed = start => Math.round(performance.now() - start)
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const authCodes = ['connector_auth_required', 'connector_auth_expired', 'connector_verification_required', 'connector_setup_required',
  'connector_configuration_required']

const bridgeMessages = {
  connector_cli_unavailable: 'Platform 未能取得可直接执行的 CLI 入口。',
  connector_preparation_required: 'Platform 要求先准备或重新校验 CLI 安装。',
  connector_call_failed: 'Platform 未取得子进程退出结果。',
  connector_auth_required: 'Platform 未能提供 CLI 所需的认证。',
  connector_auth_expired: '连接器凭据已过期或已变更。',
  connector_verification_required: '连接器凭据仍待验证。',
  connector_setup_required: '连接器还需要配置认证。',
  connector_configuration_required: '连接器还需要完成配置或授权。',
  desktop_identity_required: 'Desktop 未提供可用的本地 Platform 身份。',
  invocation_timeout: 'Platform 执行超时。',
  invocation_output_limit: 'CLI 输出超过 Bridge 上限。'
}

function bridgeFailure(error) {
  const code = error instanceof DesktopBridgeError && /^[a-z_]{1,80}$/u.test(error.code)
    ? error.code : 'bridge_unavailable'
  return { code, summary: Object.hasOwn(bridgeMessages, code) ? bridgeMessages[code] : 'Bridge 未返回有效结果。' }
}

const invalidResponse = action => new DesktopBridgeError(action, 'invalid_response')

function json(text) {
  try { return JSON.parse(text) } catch { return null }
}

function jiraPayload(result) {
  const value = json(result.stdout)
  return value?.schema_version === 1 && isObject(value.data) && !value.error ? value : null
}

function upstreamFailure(status, outcome) {
  if (status === 401 || status === 403) {
    return { outcome: 'upstream_denied', summary: `上游拒绝认证或权限（HTTP ${status}）。` }
  }
  if (Number.isInteger(status) && status >= 400 && status <= 599) {
    return { outcome, summary: `上游请求失败（HTTP ${status}）。` }
  }
  return { outcome, summary: '未取得可验证的业务结果。' }
}

const pricePattern = /^(?:最新价|latest|latestprice|latest_price)$/iu
const fieldLimit = 8
const fieldTextLimit = 64

function fieldList(pairs) {
  const fields = []
  for (const [label, raw] of pairs) {
    const value = Array.isArray(raw) ? raw[0] : raw
    if (typeof label !== 'string' || !label.trim() || fields.some(field => field.label === label.trim())) continue
    if (typeof value === 'number' && Number.isFinite(value)) {
      fields.push({ label: label.trim().slice(0, fieldTextLimit), value: String(value) })
    } else if (typeof value === 'string' && value.trim()) {
      fields.push({ label: label.trim().slice(0, fieldTextLimit), value: value.trim().slice(0, fieldTextLimit) })
    }
    if (fields.length === fieldLimit) break
  }
  return fields
}

function jiraUser(result) {
  const value = jiraPayload(result)
  if (result.exitCode === 0 && value?.meta?.command === 'user me' &&
      [value.data.name, value.data.key, value.data.accountId].some(v => typeof v === 'string' && v.trim())) {
    return { outcome: 'upstream_ok', summary: 'Jira 返回当前用户记录。',
      fields: fieldList([['显示名', value.data.displayName], ['用户名', value.data.name], ['用户 Key', value.data.key]]) }
  }
  const error = json(result.stderr)?.error ?? json(result.stdout)?.error
  return upstreamFailure(error?.http_status, result.exitCode === 0 ? 'unverified' : 'upstream_failed')
}

function positivePrice(value) {
  const scalar = Array.isArray(value) ? value[0] : value
  if (typeof scalar === 'number') return Number.isFinite(scalar) && scalar > 0
  return typeof scalar === 'string' && /^\d+(?:\.\d+)?$/u.test(scalar.trim()) && Number(scalar) > 0
}

// iFinD returns either a header row plus value rows, or one object per row.
function quotePairs(value, depth = 0) {
  if (depth > 6 || value === null || typeof value !== 'object') return null
  if (Array.isArray(value)) return value.length === 0 ? { state: 'empty', pairs: [] } : quotePairs(value[0], depth + 1)
  if (Object.hasOwn(value, 'errorcode') && ![0, '0'].includes(value.errorcode)) return { state: 'error', pairs: [] }
  if (Array.isArray(value.tables)) {
    if (value.tables.length === 0) return { state: 'empty', pairs: [] }
    const [header, ...rows] = value.tables
    const pairs = []
    if (Array.isArray(header) && header.every(label => typeof label === 'string')) {
      const row = rows.find(item => Array.isArray(item))
      if (!row) return { state: 'empty', pairs: [] }
      header.forEach((label, index) => pairs.push([label, row[index]]))
    } else {
      for (const row of value.tables) {
        const fields = isObject(row) ? (isObject(row.table) ? row.table : row) : null
        if (fields) pairs.push(...Object.entries(fields))
      }
    }
    return { state: pairs.some(([label, raw]) => pricePattern.test(label) && positivePrice(raw)) ? 'data' : 'empty', pairs }
  }
  return quotePairs(value.data ?? value.result, depth + 1)
}

function ifindQuote(result) {
  const value = json(result.stdout)
  if (result.exitCode !== 0 || value?.ok !== true || value.status_code !== 200 || value.data?.error) {
    return upstreamFailure(value?.status_code, 'upstream_failed')
  }
  const mcp = value.data?.result
  if (mcp?.isError === true) return upstreamFailure(null, 'upstream_failed')
  const content = Array.isArray(mcp?.content) ? mcp.content : []
  const quotes = [mcp?.structuredContent, ...content.map(item => item?.type === 'text' ? json(item.text) : null)]
    .filter(item => item !== null && item !== undefined)
    .map(item => quotePairs(item))
    .filter(Boolean)
  if (quotes.some(quote => quote.state === 'error')) return upstreamFailure(null, 'upstream_failed')
  const hit = quotes.find(quote => quote.state === 'data')
  if (hit) return { outcome: 'upstream_ok', summary: 'iFinD 返回最新价。', fields: fieldList(hit.pairs) }
  if (quotes.some(quote => quote.state === 'empty') || (Array.isArray(mcp?.content) && content.length === 0 && !mcp.structuredContent)) {
    return { outcome: 'upstream_empty', summary: 'iFinD 响应成功，未返回有效的最新价。' }
  }
  return { outcome: 'unverified', summary: 'iFinD 返回工具响应，未能验证其中的行情字段。' }
}

// identity.whoami carries internal IDs and forbids disclosure, so only its shape is verified.
function wecomIdentity(result) {
  const value = json(result.stdout)
  if (result.exitCode === 0 && isObject(value) &&
      typeof value.extra_identity_context === 'string' && value.extra_identity_context.trim()) {
    return { outcome: 'upstream_ok', summary: '企微返回当前会话身份。', fields: [] }
  }
  return upstreamFailure(null, result.exitCode === 0 ? 'unverified' : 'upstream_failed')
}

const gitlabCodePattern = /^[A-Z][A-Z0-9_]{0,39}$/u
const gitlabDeniedPattern = /AUTH|UNAUTHORIZED|FORBIDDEN|DENIED/u

function gitlabAuthCheck(result) {
  const value = json(result.stdout)
  if (isObject(value) && value.ok === true) {
    return { outcome: 'upstream_ok', summary: 'GitLab 凭据校验通过。', fields: [] }
  }
  const code = isObject(value?.error) && typeof value.error.code === 'string' && gitlabCodePattern.test(value.error.code)
    ? value.error.code : null
  if (!code) return upstreamFailure(null, result.exitCode === 0 ? 'unverified' : 'upstream_failed')
  return {
    outcome: gitlabDeniedPattern.test(code) ? 'upstream_denied' : 'upstream_failed',
    summary: `GitLab 返回错误码 ${code}。`
  }
}

const probes = new Map([
  ['jira-cli', {
    versionArgs: ['version', '--json'],
    version: result => {
      const value = jiraPayload(result)
      return value?.meta?.command === 'version' ? value.data.version : null
    },
    upstreamLabel: 'Jira 当前用户',
    upstreamArgs: ['--no-input', '--timeout', '12s', 'user', 'me', '--json'],
    upstream: jiraUser
  }],
  ['ifind-finance-data', {
    versionArgs: ['--version'],
    version: result => /^ifind (\d{1,6}\.\d{1,6}\.\d{1,6})$/u.exec(result.stdout?.trim())?.[1],
    upstreamLabel: 'iFinD 单证券最新价',
    upstreamArgs: ['call', 'stock', 'stock_highfreq_quotes', '--params-json',
      JSON.stringify({ symbols: '600519.SH', indicators: '最新价', data_mode: 'real_time' })],
    upstream: ifindQuote
  }],
  ['wecom', {
    versionArgs: ['--version'],
    version: result => /^wecom-cli (\d{1,6}\.\d{1,6}\.\d{1,6})(?:\s|$)/u.exec(result.stdout?.trim())?.[1],
    upstreamLabel: '企微当前会话身份',
    upstreamArgs: ['identity', 'whoami'],
    upstream: wecomIdentity
  }],
  ['gtjaqh.gitlab', {
    versionArgs: ['--version'],
    version: result => /^company-gitlab (\d{1,6}\.\d{1,6}\.\d{1,6})(?:[;\s]|$)/u.exec(result.stdout?.trim())?.[1],
    upstreamLabel: 'GitLab 凭据校验',
    upstreamArgs: ['auth', 'check'],
    upstream: gitlabAuthCheck
  }]
])

async function list(connector) {
  const { items } = await connector.list() ?? {}
  if (!Array.isArray(items) || !items.every(item => typeof item?.connectorId === 'string' &&
      connectorIdPattern.test(item.connectorId) && typeof item.name === 'string')) {
    throw invalidResponse('connector.list')
  }
  return items
}

async function describe(connector, connectorId) {
  const start = performance.now()
  try {
    const info = await connector.describe({ connectorId })
    if (info?.connectorId !== connectorId || !Array.isArray(info.adapters) ||
        !info.adapters.every(v => typeof v === 'string' && /^[a-z][a-z0-9_-]{0,31}$/u.test(v))) {
      throw invalidResponse('connector.describe')
    }
    return { durationMs: elapsed(start), adapters: info.adapters, error: null }
  } catch (error) {
    return { durationMs: elapsed(start), adapters: null, error: bridgeFailure(error) }
  }
}

async function invoke(connector, connectorId, args, inspect) {
  const start = performance.now()
  try {
    const result = await connector.invoke({ connectorId, adapter: 'cli', args })
    if (result?.connectorId !== connectorId || result.adapter !== 'cli' || !Number.isInteger(result.exitCode)) {
      throw invalidResponse('connector.invoke')
    }
    return { ...inspect(result), started: true, durationMs: elapsed(start), exitCode: result.exitCode, bridgeCode: null }
  } catch (error) {
    const failure = bridgeFailure(error)
    const started = authCodes.includes(failure.code) ||
      ['connector_cli_unavailable', 'connector_preparation_required'].includes(failure.code) ? false : null
    return { outcome: 'bridge_error', started, durationMs: elapsed(start), exitCode: null,
      bridgeCode: failure.code, summary: failure.summary }
  }
}

function versionOutcome(probe, result) {
  if (result.exitCode !== 0) return { outcome: 'nonzero', summary: 'CLI 已启动，版本命令返回非零退出码。' }
  const version = probe.version(result)
  return typeof version === 'string' && versionPattern.test(version)
    ? { outcome: 'version_ok', summary: `CLI 版本 ${version}` }
    : { outcome: 'unverified', summary: 'CLI 已启动，版本输出无法验证。' }
}

export function createAuditor(getConnector) {
  const records = new Map()
  let pendingCatalog
  let activeProbe = null

  async function readCatalog() {
    const start = performance.now()
    let connector, items
    try {
      connector = getConnector()
      items = await list(connector)
    } catch (error) {
      return { items: [], list: { durationMs: elapsed(start), error: bridgeFailure(error) } }
    }
    const listing = { durationMs: elapsed(start), error: null }
    const rows = []
    for (const { connectorId, name } of items) {
      const detail = await describe(connector, connectorId)
      rows.push({ connectorId, name, detail, probeLabel: probes.get(connectorId)?.upstreamLabel ?? null,
        record: records.get(connectorId) ?? null })
    }
    return { items: rows, list: listing, checkedAt: new Date().toISOString() }
  }

  return {
    catalog() {
      pendingCatalog ??= readCatalog().finally(() => { pendingCatalog = null })
      return pendingCatalog
    },
    async probe(connectorId) {
      const probe = probes.get(connectorId)
      if (!probe) return { status: 404, error: 'probe_not_defined' }
      if (activeProbe) return { status: 409, error: 'probe_in_progress' }
      activeProbe = connectorId
      try {
        const startedAt = new Date().toISOString()
        let connector, items
        try {
          connector = getConnector()
          items = await list(connector)
        } catch (error) {
          return { status: 502, stage: 'connector.list', failure: bridgeFailure(error) }
        }
        if (!items.some(item => item.connectorId === connectorId)) return { status: 409, error: 'not_in_catalog' }
        const detail = await describe(connector, connectorId)
        if (detail.error) return { status: 502, stage: 'connector.describe', failure: detail.error }
        if (!detail.adapters.includes('cli')) return { status: 409, error: 'no_cli_adapter' }
        const version = await invoke(connector, connectorId, probe.versionArgs, result => versionOutcome(probe, result))
        const upstream = version.outcome === 'version_ok'
          ? await invoke(connector, connectorId, probe.upstreamArgs, probe.upstream)
          : { outcome: 'skipped', started: null, durationMs: null, exitCode: null, bridgeCode: null,
            summary: '版本检查未通过，未发起上游查询。' }
        const record = { startedAt, version, upstream }
        records.set(connectorId, record)
        return { status: 200, record }
      } finally {
        activeProbe = null
      }
    }
  }
}
