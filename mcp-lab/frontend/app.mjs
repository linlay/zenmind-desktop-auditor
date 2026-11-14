import { parseRequest, validateResult, failure, problem } from './protocol.mjs';
const $ = id => document.getElementById(id);
const labels = { idle: '等待请求', running: '执行中', passed: '调用成功', 'business-failed': '工具业务失败', cancelled: '已取消', unknown: '结果未知', failed: '调用失败' };
let sdk, backendReady = false, controller, startedAt = 0, timer;
const pretty = value => JSON.stringify(value, null, 2);
function available() { return $('channel').value === 'page' ? typeof sdk?.mcp?.invoke === 'function' : backendReady; }
function refresh() {
  const ready = available();
  $('send').disabled = Boolean(controller) || !ready;
  $('cancel').disabled = !controller;
  for (const id of ['channel', 'url', 'tool', 'auth', 'arguments', 'format']) $(id).disabled = Boolean(controller);
  $('environment').dataset.ready = String(ready);
  $('environment').textContent = ready ? '宿主已连接' : '当前通道不可用';
  $('notice').classList.toggle('warning', !ready);
  $('notice').textContent = ready ? ($('channel').value === 'page' ? '使用页面 SDK 调用，Platform 负责执行远程 MCP。' : '使用受管后端 SDK 调用，参数沿用当前请求，不会自动发送。') : '请将 ZIP 导入支持 mcp.invoke 的 Desktop 并启动。普通预览不模拟宿主成功结果。';
  $('auth-note').textContent = $('auth').value === 'sso' ? 'SSO 仅支持 HTTPS。宿主自动附加身份，目标服务会收到凭据；本页面不读取 token。' : '不附加 SSO 身份，可访问 HTTP 或 HTTPS 的远程 MCP 服务。';
}
function state(value) { $('state').dataset.state = value; $('state').textContent = labels[value]; }
function block(title, text) {
  const div = document.createElement('div'); div.className = 'result-block';
  const heading = document.createElement('h3'); heading.textContent = title;
  const pre = document.createElement('pre'); pre.textContent = text; div.append(heading, pre); $('result-content').append(div);
}
function renderResult(result) {
  $('result-content').replaceChildren(); $('empty').hidden = true;
  const value = result.mcp;
  if (Object.hasOwn(value, 'structuredContent')) block('structuredContent', pretty(value.structuredContent));
  for (const [index, content] of value.content.entries()) block('content · ' + (content?.type || index + 1), typeof content?.text === 'string' ? content.text : pretty(content));
  if (!value.content.length && !Object.hasOwn(value, 'structuredContent')) block('工具结果', '服务返回了空 content 数组。');
  $('raw').textContent = pretty(result);
  state(value.isError === true ? 'business-failed' : 'passed');
}
function showFailure(error, cancelled) {
  const detail = failure(error, cancelled);
  $('empty').hidden = true; $('result-content').replaceChildren(); block(detail.code, detail.message);
  $('raw').textContent = pretty({ error: { code: detail.code, message: detail.message } }); state(detail.state);
}
function showInputError(error) { $('input-error').hidden = false; $('input-error').textContent = error.message; }
async function backend(path, body, signal) {
  const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', credentials: 'omit', redirect: 'error', signal,
    headers: { 'X-MCP-Lab': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json();
  if (!response.ok || !value.ok) throw problem(value.error?.code || 'mcp_unavailable', value.error?.message || '托管后端请求失败。');
  return value.result;
}
async function send(event) {
  event?.preventDefault(); if (controller) return;
  let input;
  $('input-error').hidden = true;
  try {
    input = parseRequest({ url: $('url').value, toolName: $('tool').value, auth: $('auth').value, argumentsText: $('arguments').value });
    if (new TextEncoder().encode(JSON.stringify({ action: 'mcp.invoke', args: input })).length > ($('channel').value === 'page' ? 65536 : 262144)) throw problem('invalid_arguments', '请求超过当前通道上限，请缩小参数。');
    if (!available()) throw problem('sdk_unavailable', '当前通道没有可用的 MCP SDK。');
  } catch (error) { showInputError(error); return; }
  const request = new AbortController(); controller = request; startedAt = performance.now();
  $('empty').hidden = true; $('result-content').replaceChildren(); block('正在执行', '已发送请求，等待远程工具返回。可以取消本次等待。');
  $('raw').textContent = '等待响应…'; state('running'); refresh();
  const updateTime = () => { $('duration').textContent = Math.round(performance.now() - startedAt) + ' ms'; };
  updateTime(); timer = setInterval(updateTime, 100);
  try {
    const result = await ($('channel').value === 'page' ? sdk.mcp.invoke(input, { signal: request.signal }) : backend('/api/mcp/invoke', input, request.signal));
    request.signal.throwIfAborted(); renderResult(validateResult(result));
  } catch (error) { showFailure(error, request.signal.aborted); }
  finally { clearInterval(timer); updateTime(); controller = undefined; refresh(); }
}
function selectTab(id, focus = false) {
  for (const name of ['result', 'raw']) {
    const active = name === id; $(name + '-tab').setAttribute('aria-selected', String(active)); $(name + '-tab').tabIndex = active ? 0 : -1; $(name + '-view').hidden = !active;
  }
  if (focus) $(id + '-tab').focus();
}
$('request-form').addEventListener('submit', send);
$('cancel').onclick = () => controller?.abort();
$('format').onclick = () => { try { $('arguments').value = pretty(JSON.parse($('arguments').value)); $('input-error').hidden = true; } catch { showInputError(problem('invalid_arguments', '参数不是合法 JSON，无法格式化。')); } };
for (const id of ['channel', 'auth']) $(id).addEventListener('change', refresh);
for (const id of ['url', 'tool', 'arguments']) $(id).addEventListener('input', () => { $('input-error').hidden = true; });
for (const name of ['result', 'raw']) {
  $(name + '-tab').onclick = () => selectTab(name);
  $(name + '-tab').onkeydown = event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); selectTab(event.key === 'Home' ? 'result' : event.key === 'End' ? 'raw' : name === 'result' ? 'raw' : 'result', true); } };
}
document.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); void send(); } });
window.addEventListener('pagehide', () => controller?.abort());
try { sdk = await import('/__desktop/bridge.js'); } catch { /* Plain browser preview has no Desktop SDK. */ }
try { backendReady = (await backend('/api/status'))?.mcp === true; } catch { /* Backend reports its own availability. */ }
refresh(); document.body.dataset.ready = 'true';
