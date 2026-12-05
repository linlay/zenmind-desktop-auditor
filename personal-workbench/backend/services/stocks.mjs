import { defaultSettings } from '../settings.mjs';
// Public endpoints remain fixed; the watchlist comes from application settings.
export const watchlist = defaultSettings.stocks;
const finite = v => typeof v === 'number' && Number.isFinite(v);
export function parseQuote(body, stock) {
  const d = body?.data;
  // fltt=2 returns decimal prices; do not divide by 100 again.
  if (body?.rc !== 0 || !d || d.f57 !== stock.symbol || !finite(d.f43) || d.f43 <= 0 || !finite(d.f170) || !Number.isInteger(d.f86) || d.f86 <= 0) throw new Error('Invalid quote');
  return { price: d.f43, change: d.f170, quotedAt: new Date(d.f86 * 1000).toISOString() };
}
export function parseHistory(body, stock) {
  if (body?.rc !== 0 || body?.data?.code !== stock.symbol || !Array.isArray(body.data.klines)) throw new Error('Invalid history');
  let previous = '';
  return body.data.klines.slice(-20).map(line => {
    const [date, , close] = String(line).split(','); const price = Number(close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= previous || !Number.isFinite(price) || price <= 0) throw new Error('Invalid history');
    previous = date; return { date, price };
  });
}
export function createStockService({ fetcher = fetch, now = Date.now, watchlist: selected = watchlist } = {}) {
  let cached, expires = 0, pending;
  async function json(host, path, params) {
    const url = new URL(path, host); url.search = new URLSearchParams(params).toString();
    const res = await fetcher(url, { signal: AbortSignal.timeout(9000), redirect: 'error', headers: { Referer: 'https://quote.eastmoney.com/', 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error('Upstream unavailable');
    const reader = res.body.getReader(); const chunks = []; let size = 0;
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 256 * 1024) throw new Error('Response too large'); chunks.push(value); } }
    finally { await reader.cancel().catch(() => {}); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  async function load(stock) {
    const [quote, history] = await Promise.allSettled([
      json('https://push2.eastmoney.com', '/api/qt/stock/get', { secid: stock.secid, fields: 'f43,f57,f58,f86,f170', fltt: '2' }).then(b => parseQuote(b, stock)),
      json('https://push2his.eastmoney.com', '/api/qt/stock/kline/get', { secid: stock.secid, fields1: 'f1,f2,f3', fields2: 'f51,f52,f53', klt: '101', fqt: '0', end: '20500101', lmt: '20' }).then(b => parseHistory(b, stock)),
    ]);
    return { id: stock.id, ...(quote.status === 'fulfilled' ? quote.value : { error: '行情暂不可用' }), history: history.status === 'fulfilled' ? history.value : [], historyError: history.status === 'rejected' };
  }
  return { async getQuotes() {
    if (cached && now() < expires) return cached;
    if (!pending) pending = Promise.all(selected.map(load)).then(quotes => {
      cached = { source: '东方财富', fetchedAt: new Date(now()).toISOString(), quotes }; expires = now() + 60000; return cached;
    }).finally(() => { pending = undefined; });
    return pending;
  } };
}
