const stateBox = document.getElementById('stateBox')
const stateText = document.getElementById('stateText')
const loginBtn = document.getElementById('loginBtn')
const refreshBtn = document.getElementById('refreshBtn')
const reportBox = document.getElementById('report')
const scopeLine = document.getElementById('scopeLine')
const stamp = document.getElementById('stamp')

const SCOPE_LABEL = { ALL: '全国', REGION: '大区', OFFICE: '分公司', SELF: '本人' }
const STATUS_LABEL = {
  pending: '待确认',
  confirmed: '已确认',
  partial_shipped: '部分发货',
  shipped: '已发货',
  cancelled: '已取消'
}

const wan = cents => `${(cents / 1e6).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} 万元`
const pct = value => (value === null || value === undefined ? '—' : `${value.toFixed(1)}%`)
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
const tag = (yes, text) => `<span class="tag ${yes ? 'yes' : 'no'}">${text}</span>`

function setState(text, isError = false, showLogin = false) {
  stateBox.hidden = false
  stateBox.classList.toggle('error', isError)
  stateText.textContent = text
  loginBtn.hidden = !showLogin
  reportBox.hidden = true
}

function fillRows(tableId, rows) {
  document.querySelector(`#${tableId} tbody`).innerHTML = rows.join('')
}

function renderCards(overview) {
  const attainClass = overview.attainPct === null ? '' : overview.attainPct >= 100 ? 'good' : 'bad'
  const cards = [
    { label: '下单业绩', value: wan(overview.grossCents), sub: `${overview.orderCount} 笔有效订单` },
    { label: '目标达成率', value: pct(overview.attainPct), sub: `目标 ${wan(overview.targetCents)}`, cls: attainClass },
    { label: '商品毛利', value: wan(overview.marginCents), sub: `毛利率 ${pct(overview.marginPct)}` },
    { label: '已核销回款', value: wan(overview.allocatedCents), sub: `回款率 ${pct(overview.collectPct)}` },
    { label: '应收净额', value: wan(overview.arCents), sub: `已收货退货 ${wan(overview.receivedReturnCents)}` }
  ]
  document.getElementById('cards').innerHTML = cards
    .map(card => `<div class="card"><div class="label">${card.label}</div><div class="value ${card.cls || ''}">${card.value}</div><div class="sub">${card.sub}</div></div>`)
    .join('')
}

function renderMonths(months) {
  fillRows('monthTable', months.map(row => {
    const miss = row.attainPct !== null && row.attainPct < 100
    const width = row.attainPct === null ? 0 : Math.min(100, row.attainPct)
    return `<tr>
      <td>${esc(row.month)}</td>
      <td class="num">${wan(row.targetCents)}</td>
      <td class="num">${wan(row.actualCents)}</td>
      <td class="num">${row.orders}</td>
      <td class="num ${miss ? 'pct-bad' : 'pct-good'}">${pct(row.attainPct)}</td>
      <td><div class="bar ${miss ? 'miss' : ''}"><i style="width:${width}%"></i></div></td>
    </tr>`
  }))
}

function renderCategories(categories) {
  fillRows('categoryTable', categories.map(row => `<tr>
    <td>${esc(row.category)}</td>
    <td class="num">${row.qty}</td>
    <td class="num">${wan(row.netCents)}</td>
    <td class="num">${pct(row.sharePct)}</td>
    <td class="num">${wan(row.marginCents)}</td>
    <td class="num">${pct(row.marginPct)}</td>
  </tr>`))
}

function renderChannels(channels) {
  fillRows('channelTable', channels.map(row => `<tr>
    <td>${esc(row.channel)}</td>
    <td class="num">${row.orders}</td>
    <td class="num">${wan(row.totalCents)}</td>
    <td class="num">${pct(row.sharePct)}</td>
  </tr>`))
}

function renderCustomers(customers) {
  fillRows('customerTable', customers.map(row => `<tr>
    <td>${esc(row.customer)}</td>
    <td>${esc(row.segment)}</td>
    <td class="num">${row.orders}</td>
    <td class="num">${wan(row.totalCents)}</td>
    <td class="num">${pct(row.sharePct)}</td>
  </tr>`))
}

function renderReturns(returns) {
  fillRows('returnTable', returns.map(row => `<tr>
    <td>${esc(row.status)}</td>
    <td class="num">${row.returns}</td>
    <td class="num">${wan(row.amountCents)}</td>
    <td>${tag(row.reducesSales, row.reducesSales ? '是' : '否')}</td>
  </tr>`))
}

function renderStatus(rows) {
  fillRows('statusTable', rows.map(row => `<tr>
    <td>${esc(STATUS_LABEL[row.status] || row.status)}</td>
    <td class="num">${row.orders}</td>
    <td class="num">${wan(row.totalCents)}</td>
    <td>${tag(row.counted, row.counted ? '计入' : '不计入')}</td>
  </tr>`))
}

function render(report) {
  const { scope, period, overview, inventory } = report
  const scopeName = SCOPE_LABEL[scope.scopeType] || scope.scopeType || '未知'
  scopeLine.textContent = [
    scope.region && scope.city ? `${scope.region} · ${scope.city}` : null,
    scope.employeeId ? `员工 ${scope.employeeId}` : null,
    `权限范围：${scopeName}`,
    period.minDate && period.maxDate ? `账期 ${period.minDate} ~ ${period.maxDate}` : null
  ].filter(Boolean).join(' ｜ ')

  stamp.textContent = `数据时间 ${new Date(report.generatedAt).toLocaleString('zh-CN')}`

  renderCards(overview)
  renderMonths(report.months)
  renderCategories(report.categories)
  renderChannels(report.channels)
  renderCustomers(report.customers)
  renderReturns(report.returns)
  renderStatus(report.statusBreakdown)

  document.getElementById('inventoryLine').textContent = inventory.snapshotDate
    ? `库存快照（${inventory.snapshotDate}）：${inventory.warehouses} 个仓库、${inventory.products} 个商品，在库 ${inventory.onHand.toLocaleString('zh-CN')} 件，预留 ${inventory.reserved.toLocaleString('zh-CN')} 件。`
    : '暂无库存快照数据。'

  stateBox.hidden = true
  reportBox.hidden = false
}

async function load() {
  refreshBtn.disabled = true
  setState('正在从区域销售连接器读取数据…')
  try {
    const response = await fetch('/api/report', { headers: { Accept: 'application/json' } })
    const payload = await response.json().catch(() => null)
    if (!response.ok || !payload) {
      const code = payload?.error?.code || 'request_failed'
      const message = payload?.error?.message || `请求失败（HTTP ${response.status}）`
      const authRequired = code === 'connector_auth_required' || code === 'connector_auth_expired'
      setState(message, true, authRequired)
      return
    }
    render(payload)
  } catch (error) {
    setState(`无法连接报告服务：${error.message}`, true)
  } finally {
    refreshBtn.disabled = false
  }
}

loginBtn.addEventListener('click', async () => {
  loginBtn.disabled = true
  try {
    const { desktop } = await import('/__desktop/bridge.js')
    const { status } = await desktop.authenticateConnector({ connectorId: 'regional_sales' })
    if (status === 'authorized') {
      await load()
      return
    }
    setState(`登录未完成（${status}）`, true, true)
  } catch (error) {
    setState(`无法发起登录：${error.message}`, true, true)
  } finally {
    loginBtn.disabled = false
  }
})

refreshBtn.addEventListener('click', load)
load()
