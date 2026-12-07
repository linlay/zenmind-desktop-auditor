const byId = id => document.getElementById(id)
const refresh = byId('refresh')
const status = byId('status')
const rows = byId('rows')
const localHostnames = ['127.0.0.1', 'localhost']
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium', hour12: false })
const statusLabels = {
  version_ok: '版本通过', upstream_ok: '取数成功', upstream_empty: '响应成功 · 无数据',
  upstream_denied: '上游拒绝', upstream_failed: '上游失败', unverified: '结果待确认',
  bridge_error: 'Bridge 失败', nonzero: 'CLI 退出非零', skipped: '未执行'
}
const apiErrors = {
  local_only: '请在本机 Desktop 站点中打开应用。', probe_in_progress: '已有探测正在运行。',
  not_in_catalog: '连接器已不在 Bridge 目录中。', no_cli_adapter: '连接器当前没有 CLI adapter。',
  probe_not_defined: '没有已知的安全探测命令。'
}
const headers = { 'X-CLI-Audit': '1' }
let endpoint
let items = []
let loading = false
let active = null

function node(tag, text, className) {
  const el = document.createElement(tag)
  if (text !== undefined) el.textContent = text
  if (className) el.className = className
  return el
}

function badge(text, tone = 'neutral') {
  return node('span', text, `badge ${tone}`)
}

function showStatus(text, error = false) {
  status.textContent = text
  status.classList.toggle('error', error)
  status.hidden = !text
}

async function request(path, method = 'GET') {
  const response = await fetch(`${endpoint}${path}`, { method, headers, cache: 'no-store', redirect: 'error' })
  return response.json()
}

function fieldList(fields) {
  if (!Array.isArray(fields)) return null
  const list = node('dl', undefined, 'fields')
  for (const field of fields) {
    if (!field || typeof field.label !== 'string' || typeof field.value !== 'string') continue
    list.append(node('dt', field.label), node('dd', field.value))
  }
  return list.childElementCount ? list : null
}

function stageCard(label, stage) {
  const card = node('div', undefined, 'stage')
  const tone = stage.outcome.endsWith('_ok') ? 'good' : stage.outcome === 'skipped' ? 'neutral' : 'attention'
  const heading = node('div', undefined, 'stage-heading')
  heading.append(node('strong', label), badge(statusLabels[stage.outcome], tone))
  card.append(heading, node('p', stage.summary))
  const fields = fieldList(stage.fields)
  if (fields) card.append(fields)
  const diagnostic = []
  if (stage.started !== null) diagnostic.push(stage.started ? 'CLI 已启动' : 'CLI 未启动')
  if (stage.outcome === 'bridge_error' && stage.started === null) diagnostic.push('启动状态未知')
  if (stage.durationMs !== null) diagnostic.push(`${stage.durationMs} ms`)
  if (stage.outcome !== 'skipped') diagnostic.push(`退出码 ${stage.exitCode ?? '—'}`)
  if (stage.bridgeCode) diagnostic.push(stage.bridgeCode)
  if (diagnostic.length) card.append(node('code', diagnostic.join(' · '), 'diagnostic'))
  return card
}

function connectorRow(item) {
  const hasCLI = item.detail.adapters?.includes('cli')
  const row = node('article', undefined, `connector${hasCLI ? ' cli' : ''}`)
  const line = node('div', undefined, 'connector-line')
  const identity = node('div', undefined, 'identity')
  identity.append(node('h3', item.name || item.connectorId), node('code', item.connectorId))
  const adapters = node('div', undefined, 'adapters')
  if (item.detail.error) {
    adapters.append(badge('描述失败', 'attention'), node('code', item.detail.error.code, 'diagnostic'))
  } else {
    for (const adapter of item.detail.adapters) adapters.append(badge(adapter.toUpperCase(), adapter === 'cli' ? 'good' : 'neutral'))
    if (!item.detail.adapters.length) adapters.append(badge('无执行 adapter'))
  }
  adapters.append(node('span', `描述 ${item.detail.durationMs} ms`, 'muted'))
  const action = node('div', undefined, 'action')
  if (item.probeLabel && hasCLI) {
    const trigger = node('button', active === item.connectorId ? '探测中…' : item.record ? '重新探测' : '运行探测')
    trigger.type = 'button'
    trigger.setAttribute('aria-label', `${trigger.textContent} ${item.connectorId}`)
    trigger.disabled = loading || active !== null
    trigger.addEventListener('click', () => runProbe(item))
    action.append(trigger)
  } else {
    action.append(node('span', item.detail.error ? '未探测 · adapter 未知' : hasCLI ? '未探测 · 无已知命令' : '未探测 · 无 CLI', 'muted'))
  }
  line.append(identity, adapters, action)
  row.append(line)
  if (item.record) {
    const stages = node('div', undefined, 'stages')
    stages.append(stageCard('CLI 版本', item.record.version), stageCard(item.probeLabel, item.record.upstream))
    row.append(stages, node('p', `最近探测 ${time.format(new Date(item.record.startedAt))}`, 'record-time'))
  } else if (hasCLI && item.probeLabel) {
    row.append(node('p', `未探测 · 先检查版本，再查询${item.probeLabel}`, 'record-time'))
  }
  return row
}

function render() {
  refresh.disabled = loading || active !== null
  rows.replaceChildren(...items.map(connectorRow))
  const valid = byId('total').dataset.loaded === 'true'
  byId('total').textContent = valid ? items.length : '—'
  byId('cli-count').textContent = valid ? items.filter(item => item.detail.adapters?.includes('cli')).length : '—'
  byId('version-count').textContent = valid ? items.filter(item => item.record?.version.outcome === 'version_ok').length : '—'
  byId('upstream-count').textContent = valid ? items.filter(item => item.record?.upstream.outcome === 'upstream_ok').length : '—'
}

async function refreshCatalog() {
  if (loading || active) return
  loading = true
  showStatus('正在读取 Bridge 目录及各项 adapter…')
  render()
  try {
    if (!localHostnames.includes(location.hostname)) throw new Error(apiErrors.local_only)
    if (!endpoint) {
      const response = await fetch('/api/endpoint', { headers, cache: 'no-store', redirect: 'error' })
      const { port } = await response.json()
      if (!response.ok || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error(apiErrors.local_only)
      endpoint = `http://127.0.0.1:${port}`
    }
    const result = await request('/audit/catalog')
    if (result.list?.error) throw new Error(`connector.list · ${result.list.error.code} · ${result.list.durationMs} ms。${result.list.error.summary}`)
    if (!Array.isArray(result.items)) throw new Error('应用后端返回了无法识别的目录结果。')
    // Only CLI connectors can be probed; keep describe failures visible for diagnosis.
    items = result.items.filter(item => item.detail.error || item.detail.adapters?.includes('cli'))
    byId('total').dataset.loaded = 'true'
    byId('catalog-time').textContent = `${time.format(new Date(result.checkedAt))} · list ${result.list.durationMs} ms`
    showStatus(items.length ? '' : '当前 Bridge 目录中没有声明 CLI 的连接器。')
  } catch (error) {
    items = []
    byId('total').dataset.loaded = 'false'
    byId('catalog-time').textContent = ''
    showStatus(error instanceof TypeError ? '无法访问本机 Desktop 托管后端。' : error.message, true)
  } finally {
    loading = false
    render()
  }
}

async function runProbe(item) {
  if (active || loading) return
  active = item.connectorId
  showStatus(`正在探测 ${active}…`)
  render()
  try {
    const result = await request(`/audit/probe/${item.connectorId}`, 'POST')
    if (result.failure) showStatus(`${result.stage} · ${result.failure.code}。${result.failure.summary}`, true)
    else if (!result.record) showStatus(apiErrors[result.error] ?? '探测请求未完成。', true)
    else {
      item.record = result.record
      showStatus(`${item.connectorId} 探测完成。`)
    }
  } catch {
    showStatus('与本机后端的连接中断，执行结果未知。', true)
  } finally {
    active = null
    render()
    rows.querySelector(`button[aria-label="重新探测 ${item.connectorId}"]`)?.focus()
  }
}

refresh.addEventListener('click', refreshCatalog)
refreshCatalog()
