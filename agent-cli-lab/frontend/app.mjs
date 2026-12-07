import { awaitingCard } from './awaiting.mjs';
import { executeExamples } from './execute-examples.mjs';
import { setupComposerOptions } from './composer-options.mjs';
import { beginCall, openHistory, updateCall } from './call-history.mjs';

const $ = id => document.getElementById(id);
const pretty = value => JSON.stringify(value, null, 2);
const pages = { chat: '对话 Query', observe: '事件 JSONL', execute: '执行 Execute', tests: 'CLI 测试', provider: '模型配置' };
const work = ['chat', 'observe', 'execute'];
const post = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agent-CLI-Lab': '1' }, body: JSON.stringify(body) });
const messages = {
  invalid_provider_url: '请输入 HTTPS Provider 地址。本机调试也支持环回 HTTP 地址。',
  provider_key_required: '请填写 API Key。更换 Provider 地址时需要重新输入。',
  invalid_provider: '请检查 Provider 地址、协议、模型 ID 和 API Key。',
  invalid_cli_options: '请检查超时、请求 ID、模型和引用。',
  cli_failed: 'CLI 返回失败，查看 stderr。',
  invalid_cli_sse: 'SSE 验证失败。',
  cli_not_found: 'Desktop 提供的后端 PATH 中没有 agent-platform。请检查 Desktop 的 Platform CLI 接入。',
  cli_unavailable: '无法从后端 PATH 启动 Agent Platform CLI，请检查 Desktop 的 Platform 安装。',
  platform_unsupported: 'Agent CLI Lab 仅支持 macOS 和 Windows Desktop。',
  chat_not_owned: '该 Chat 不属于当前 Lab 会话或所选智能体。',
  cli_busy: '独立 CLI 正在占用 Lab 数据目录，请等待当前调用退出。',
  awaiting: '等待人工处理',
  cancelled: '调用已取消。',
  cli_timeout: 'CLI 调用超时。',
  files_too_large: '附件总大小超过 10 MiB。',
  invalid_file_field: '附件名称须唯一，以英文字母开头，并只使用字母、数字、下划线或连字符。',
  invalid_file_name: '附件文件名不符合本机兼容规则。',
  duplicate_file_name: '附件文件名不能重复。'
};
let chatId = '', pending = null, refreshing = false, savingProvider = false;
let testCases = [], testsLoaded = false, providerConfigured = false;
const agentSelections = { query: '', execute: '' };
const agentDetails = new Map();
const agentLists = { query: [], execute: [] };
const testResults = new Map();
const composer = Object.fromEntries(work.map(page => [page, setupComposerOptions($(page + '-options'), page)]));
const currentPage = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'chat';
const agentRole = page => page === 'execute' ? 'execute' : 'query';
const detailFor = page => agentDetails.get(agentSelections[agentRole(page)]);
const describe = failure => messages[failure] || failure || '未知错误';

function navigate() {
  const page = currentPage();
  $('heading').textContent = pages[page];
  document.querySelectorAll('[data-view]').forEach(view => { view.hidden = view.dataset.view !== page; });
  if (page === 'tests') void loadTests();
  if (page === 'provider') void loadProvider();
  showAgentPicker();
  syncButtons();
  document.querySelectorAll('[data-page]').forEach(link => {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}
window.addEventListener('hashchange', navigate);

const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const themeKey = 'agent-cli-lab-theme';
let selectedTheme;
try { selectedTheme = localStorage.getItem(themeKey); } catch { /* Browser storage can be disabled. */ }
if (!['light', 'dark'].includes(selectedTheme)) selectedTheme = null;
function renderTheme() {
  const dark = selectedTheme ? selectedTheme === 'dark' : systemTheme.matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme-icon').textContent = dark ? '☀' : '☾';
  $('theme-label').textContent = dark ? '白天' : '黑夜';
  $('theme-toggle').setAttribute('aria-label', dark ? '切换至白天' : '切换至黑夜');
}
systemTheme.addEventListener('change', renderTheme);
$('theme-toggle').addEventListener('click', () => {
  selectedTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(themeKey, selectedTheme); } catch { /* The current window can still switch. */ }
  renderTheme();
});
renderTheme();

const scrollTimers = new WeakMap();
document.addEventListener('scroll', ({ target }) => {
  if (!(target instanceof HTMLElement) || !target.matches('[data-scroll], textarea')) return;
  clearTimeout(scrollTimers.get(target));
  target.classList.add('is-scrolling');
  scrollTimers.set(target, setTimeout(() => {
    target.classList.remove('is-scrolling');
    scrollTimers.delete(target);
  }, 3000));
}, { capture: true, passive: true });

function followOutput(panel, update) {
  const follow = panel.clientHeight > 0 && panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 12;
  update();
  if (follow) panel.scrollTop = panel.scrollHeight;
}

const commands = { list: 'catalog agent list', show: 'catalog agent show', query: 'query --format jsonl', observe: 'query --format jsonl', execute: 'execute' };
async function call(input, { id = crypto.randomUUID(), source, title, onEvent, onContent, onStdout } = {}) {
  const { operation, agentKey } = input;
  const origin = source ?? ({ list: 'catalog', show: 'catalog', diagnostic: 'tests' })[operation] ?? operation;
  const command = title ?? commands[operation] ?? input.caseId;
  const entry = beginCall(id, origin, agentKey ? command + ' · ' + agentKey : command, agentKey);
  try {
    const response = await fetch('/api/cli/run', post({ ...input, id }));
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw Error(describe(body.failure ?? 'HTTP ' + response.status));
    }
    let pendingLine = '', final;
    const stream = response.body.pipeThrough(new TextDecoderStream());
    for await (const chunk of stream) {
      const lines = (pendingLine + chunk).split('\n');
      pendingLine = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const value = JSON.parse(line);
        if (value.type === 'event') onEvent?.(value.jsonl);
        if (value.type === 'stdout') onStdout?.(value.text);
        if (value.type === 'query-content') onContent?.(value);
        if (value.type === 'start') updateCall(entry, { invocation: value.invocation, identity: value.identity });
        if (value.type === 'result') final = value;
      }
    }
    if (!final || pendingLine) throw Error('CLI 响应在收到退出结果前中断。');
    const { identity, exitCode, exitSignal, elapsedMs, rawStdout, stderr, ok, failure } = final;
    updateCall(entry, { identity, end: { outcome: ok ? '已完成' : describe(failure), exitCode, exitSignal, elapsedMs, stdout: rawStdout, stderr } });
    return final;
  } catch (error) {
    updateCall(entry, { error: error.message });
    throw error;
  }
}

function notice(text = '') {
  $('connection-notice').hidden = !text;
  $('connection-notice').textContent = text;
}

function showAgentPicker() {
  const page = currentPage();
  for (const role of ['query', 'execute']) {
    $(role + '-agent-picker').hidden = page === 'provider' || role !== agentRole(page);
    const select = $(role + '-agent');
    select.replaceChildren(...agentLists[role].map(agent => new Option(agent.name || agent.key, agent.key)));
    for (const option of select.options) option.title = option.value;
    if (!select.options.length) select.add(new Option(role === 'execute' ? '暂无执行智能体' : '暂无对话智能体', ''));
    select.value = agentSelections[role];
  }
}

function syncButtons() {
  const busy = refreshing || savingProvider || Boolean(pending);
  $('refresh').disabled = busy;
  for (const role of ['query', 'execute']) $(role + '-agent').disabled = busy || !agentSelections[role];
  for (const page of work) {
    $(page + '-send').disabled = busy || !detailFor(page) || (page === 'execute' && detailFor(page).canExecute !== true);
    document.querySelector(`[data-view="${page}"] [data-cancel]`).disabled = page !== pending?.page || pending.cancelled;
  }
  $('execute-capability').hidden = busy || agentLists.execute.length > 0;
  $('execute-example').disabled = busy;
  $('new-chat').disabled = Boolean(pending);
  $('test-all').disabled = busy || !testCases.length;
  $('test-stop').disabled = pending?.page !== 'tests' || pending.cancelled;
  $('provider-save').disabled = busy;
  $('provider-test').disabled = busy || !providerConfigured;
  for (const button of document.querySelectorAll('[data-test-run]')) button.disabled = busy;
}

async function loadAgent(agentKey) {
  if (!agentKey || agentDetails.has(agentKey)) return;
  const response = await call({ operation: 'show', agentKey });
  if (!response.ok || response.result?.agentKey !== agentKey) throw Error(describe(response.failure || 'invalid_catalog_result'));
  agentDetails.set(agentKey, response.result);
}

function syncComposerAgents() {
  for (const page of work) composer[page].setAgent(detailFor(page) ?? null);
}

async function refresh() {
  if (refreshing || pending || savingProvider) return;
  refreshing = true;
  syncButtons();
  notice();
  agentDetails.clear();
  try {
    const response = await call({ operation: 'list' });
    if (!response.ok || !Array.isArray(response.result)) throw Error(describe(response.failure || 'invalid_catalog_result'));
    const previousQuery = agentSelections.query;
    const agents = response.result.filter(agent => typeof agent?.key === 'string');
    for (const agent of agents) {
      if (!agent.engine || agent.engine === 'native') await loadAgent(agent.key);
    }
    agentLists.query = agents.filter(agent => agent.key !== 'lab-executor');
    agentLists.execute = agents.filter(agent => agentDetails.get(agent.key)?.canExecute === true);
    for (const [role, preferred] of [['query', 'lab-assistant'], ['execute', 'lab-executor']]) {
      const available = agentLists[role];
      if (!available.some(agent => agent.key === agentSelections[role])) {
        agentSelections[role] = available.find(agent => agent.key === preferred)?.key ?? available[0]?.key ?? '';
      }
    }
    await loadAgent(agentSelections.query);
    showAgentPicker();
    if (previousQuery && previousQuery !== agentSelections.query) resetChat();
    if (!agents.length && response.setupDirectory) notice('没有可用智能体。CLI 运行目录为 ' + response.setupDirectory);
  } catch (error) {
    notice(error.message);
  } finally {
    syncComposerAgents();
    refreshing = false;
    syncButtons();
  }
}

function resetChat() {
  chatId = '';
  $('chat-id').textContent = '发送后显示 Chat ID，下一条消息会续用它。';
  $('conversation').replaceChildren();
}

function bubble(kind, title, content, callId) {
  const element = document.createElement('div');
  element.className = 'bubble ' + kind;
  const heading = document.createElement('div');
  heading.className = 'bubble-heading';
  const label = document.createElement('small');
  label.textContent = title;
  heading.append(label);
  if (callId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'text-button';
    button.textContent = 'CLI 记录';
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => openHistory({ id: callId, source: 'query' }));
    heading.append(button);
  }
  const text = document.createTextNode(content);
  element.append(heading, text);
  followOutput($('chat-history'), () => $('conversation').append(element));
  return { element, label, text };
}

function streamingReply() {
  const { element, label, text } = bubble('assistant', '生成中', '');
  element.setAttribute('aria-busy', 'true');
  const blocks = new Map();
  let frame = null;
  const content = () => [...blocks.values()].filter(Boolean).join('\n\n');
  return {
    update({ contentId, action, text: patch }) {
      if (action === 'remove') blocks.delete(contentId);
      if (action === 'append') blocks.set(contentId, (blocks.get(contentId) ?? '') + patch);
      if (action === 'replace') blocks.set(contentId, patch);
      if (frame === null) frame = requestAnimationFrame(() => {
        frame = null;
        followOutput($('chat-history'), () => { text.data = content(); });
      });
    },
    finish(status, finalText, fallback, awaiting) {
      if (frame !== null) cancelAnimationFrame(frame);
      followOutput($('chat-history'), () => {
        label.textContent = status;
        label.hidden = Boolean(awaiting);
        text.data = (finalText ?? content()) || fallback;
        if (awaiting) element.append(awaiting);
        element.removeAttribute('aria-busy');
      });
    }
  };
}

async function readFiles(page) {
  const files = [...$(page + '-files').files];
  if (files.length > 8 || files.reduce((sum, file) => sum + file.size, 0) > 10 * 1024 * 1024) throw Error('最多 8 个附件，总计 10 MiB。');
  return Promise.all(files.map((file, index) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, base64: reader.result.split(',')[1],
      ...(page === 'execute' && { field: $('field-' + index).value.trim() }) });
    reader.onerror = () => reject(Error('读取附件失败'));
    reader.readAsDataURL(file);
  })));
}

async function run(page) {
  if (pending || refreshing || savingProvider || !detailFor(page) || (page === 'execute' && detailFor(page).canExecute !== true)) return;
  const job = { page, id: crypto.randomUUID(), started: false, cancelled: false };
  pending = job;
  syncButtons();
  notice();
  let reply;
  try {
    const operation = page === 'chat' ? 'query' : page;
    const agentKey = agentSelections[agentRole(page)];
    const message = $(page + '-message').value;
    const skills = composer[page].readSkills();
    const files = await readFiles(page);
    if (job.cancelled) throw Error(describe('cancelled'));
    const input = { operation, agentKey, message, skills, files, options: composer[page].readOptions() };
    if (page === 'chat') {
      if (chatId) input.chatId = chatId;
      bubble('user', '你', message, job.id);
      reply = streamingReply();
    }
    if (page === 'execute') {
      try {
        input.input = JSON.parse($('execute-input').value);
        input.schema = JSON.parse($('execute-schema').value);
      } catch { throw Error('请检查 Input 和 Schema 的 JSON 语法。'); }
      showAwaiting('execute');
      $('execute-output').textContent = '等待 CLI 退出…';
      $('execute-panel').scrollTop = 0;
    }
    const events = $('events');
    const lines = [];
    if (page === 'observe') {
      showAwaiting('observe');
      events.textContent = '等待事件…';
    }
    job.started = true;
    const value = await call(input, { id: job.id, onContent: reply?.update, onEvent(line) {
      lines.push(line);
      if (lines.length > 400) lines.shift();
      followOutput($('event-panel'), () => { events.textContent = lines.join('\n'); });
    } });
    const outputLimited = page === 'chat' && ['length', 'max_tokens', 'max_output_tokens'].includes(value.result?.finishReason);
    const status = value.ok ? (outputLimited ? '模型达到输出上限' : '已完成') : describe(value.failure);
    const awaiting = value.failure === 'awaiting' ? awaitingCard(value) : null;
    if (page === 'chat') {
      if (value.ok || value.failure === 'awaiting' || value.identity.runId) chatId = value.identity.chatId || chatId;
      if (chatId) $('chat-id').textContent = 'Chat ' + chatId + (value.identity.runId ? ' · Run ' + value.identity.runId : '');
      const fallback = value.ok ? '本次没有返回正文。' : awaiting || value.failure === 'cancelled' ? '' : value.stderr || '';
      reply.finish(status, value.result?.content, fallback, awaiting);
      if (value.ok) {
        $('chat-message').value = '';
        $('chat-files').value = '';
        updateAttachmentCount('chat');
      }
    } else if (page === 'observe') {
      showAwaiting(page, awaiting);
      followOutput($('event-panel'), () => {
        events.textContent = [...lines, '', status, pretty(value.identity), value.stderr || ''].join('\n').trim();
      });
    } else {
      showAwaiting(page, awaiting);
      $('execute-output').textContent = [awaiting ? '' : status, pretty(value.identity), value.result ? pretty(value.result) : value.stderr].filter(Boolean).join('\n');
    }
    if (!value.ok && value.failure !== 'awaiting' && value.failure !== 'cancelled') notice(status);
  } catch (error) {
    reply?.finish(error.message, undefined, error.message);
    notice(error.message);
  } finally {
    pending = null;
    syncButtons();
  }
}

function showAwaiting(page, card) {
  const target = $(page + '-awaiting');
  target.replaceChildren(...(card ? [card] : []));
  target.hidden = !card;
}

function updateAttachmentCount(page) {
  const files = [...$(page + '-files').files];
  const count = $(page + '-file-count');
  count.hidden = !files.length;
  count.textContent = files.length;
  count.parentElement.title = files.map(file => file.name).join('\n');
  if (page === 'execute') $('execute-file-details').hidden = !files.length;
}

async function loadAbout() {
  try {
    const response = await fetch('/api/info');
    if (!response.ok) return;
    const { version } = await response.json();
    if (typeof version !== 'string') return;
    $('nav-version').textContent = 'v' + version;
    $('about-version').textContent = 'v' + version;
  } catch { /* The About dialog can still open. */ }
}
$('open-about').addEventListener('click', () => $('about-dialog').showModal());

async function request(url, body = {}) {
  const response = await fetch(url, post(body));
  const result = await response.json();
  if (!response.ok) throw Error(describe(result.failure));
  return result;
}
function showProvider(result) {
  providerConfigured = result.configured;
  $('provider-url').value = result.baseUrl ?? '';
  $('provider-model').value = result.modelId ?? '';
  $('provider-endpoint').value = result.endpointPath ?? '';
  $('provider-protocol').replaceChildren(...result.protocols.map(value => new Option(value, value)));
  if (result.protocol) $('provider-protocol').value = result.protocol;
  if (result.runtimeDir) $('runtime-directory').textContent = result.runtimeDir;
  $('provider-key').placeholder = result.configured ? '已保存，留空保留' : '输入模型服务的 API Key';
  $('provider-status').textContent = result.configured ? '已保存 Provider 配置。' : '配置 Provider 后，Lab 助手即可调用模型。';
  syncButtons();
}
async function loadProvider() {
  try { showProvider(await request('/api/provider/read')); }
  catch (error) { $('provider-status').textContent = error.message; }
}
$('provider-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (pending || savingProvider) return;
  savingProvider = true;
  syncButtons();
  try {
    const result = await request('/api/provider/save', {
      baseUrl: $('provider-url').value.trim(), modelId: $('provider-model').value.trim(),
      protocol: $('provider-protocol').value, endpointPath: $('provider-endpoint').value.trim(), apiKey: $('provider-key').value
    });
    $('provider-key').value = '';
    showProvider(result);
  } catch (error) { $('provider-status').textContent = error.message; }
  finally { savingProvider = false; syncButtons(); }
});
$('provider-test').addEventListener('click', async () => {
  if (pending || savingProvider || refreshing) return;
  pending = { page: 'provider' };
  syncButtons();
  $('provider-status').textContent = '正在用 Lab 助手验证模型请求…';
  try {
    const result = await call({ operation: 'diagnostic', caseId: 'query-text', agentKey: 'lab-assistant' },
      { source: 'provider', title: '测试 Provider' });
    $('provider-status').textContent = result.ok ? `已收到模型回复（${result.elapsedMs} ms）。` :
      `${describe(result.failure)} 已记录 CLI 返回。`;
  } catch (error) { $('provider-status').textContent = error.message; }
  finally { pending = null; syncButtons(); }
});
async function loadTests() {
  if (testsLoaded) return;
  try {
    testCases = (await request('/api/cli/cases')).cases;
    testsLoaded = true;
    const target = $('test-rows');
    for (const item of testCases) {
      const row = target.insertRow();
      const command = document.createElement('button');
      command.type = 'button';
      command.className = 'text-button';
      const name = document.createElement('code');
      name.textContent = item.command;
      command.append(name);
      command.addEventListener('click', () => showTestResult(item, testResults.get(item.id)));
      row.insertCell().append(command);
      row.insertCell().textContent = item.scope;
      const result = row.insertCell();
      result.className = 'numeric';
      result.textContent = '—';
      result.id = 'exit-' + item.id;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '运行';
      button.dataset.testRun = item.id;
      button.setAttribute('aria-label', '运行 ' + item.command);
      button.addEventListener('click', () => { void runTests([item]); });
      row.insertCell().append(button);
    }
    syncButtons();
  } catch (error) { $('test-status').textContent = error.message; }
}
function showTestResult(item, result) {
  $('test-title').textContent = item.command;
  $('test-stdout').textContent = (result?.stdout ?? result?.rawStdout) || '—';
  $('test-stderr').textContent = result?.stderr || '—';
  $('test-stderr').parentElement.scrollTop = 0;
  const outcome = result?.ok ? (result.sseCheck ? 'SSE 验证通过' : '已完成') : describe(result?.failure);
  $('test-status').textContent = result ? `退出码 ${result.exitCode ?? '—'} · ${result.elapsedMs} ms · ${outcome}${result.sseCheck ? ' · ' + result.sseCheck.message : ''}` :
    '该命令尚未运行。';
}
async function runTests(items) {
  if (pending || refreshing || savingProvider || !items.length) return;
  const job = { page: 'tests', cancelled: false, started: false };
  pending = job;
  syncButtons();
  try {
    for (const [i, item] of items.entries()) {
      if (job.cancelled) break;
      job.id = crypto.randomUUID();
      job.started = true;
      $('test-title').textContent = item.command;
      $('test-status').textContent = `运行中（${i + 1}/${items.length}）`;
      $('test-stdout').replaceChildren();
      $('test-stderr').textContent = '—';
      try {
        const result = await call({ operation: 'diagnostic', caseId: item.id, agentKey: agentSelections[item.id === 'execute-output' ? 'execute' : 'query'] || undefined },
          { id: job.id, title: item.command, onStdout: text => {
            followOutput($('test-stdout').parentElement, () => $('test-stdout').append(text));
          } });
        testResults.set(item.id, result);
        $('exit-' + item.id).textContent = result.exitCode ?? '—';
        showTestResult(item, result);
      } catch (error) { $('test-status').textContent = error.message; }
      finally { job.started = false; }
    }
  } finally { pending = null; syncButtons(); }
}
async function cancelPending(page) {
  if (pending?.page !== page) return;
  const job = pending, id = job.id;
  job.cancelled = true;
  syncButtons();
  if (!job.started) return;
  try {
    for (let attempt = 0; attempt < 24 && pending === job && job.id === id; attempt++) {
      const response = await fetch('/api/cli/cancel', post({ id }));
      if (response.ok) return;
      if (response.status !== 404) throw Error('取消请求失败。');
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (pending === job && job.started) throw Error('尚未收到取消回执。');
  } catch (error) {
    if (pending === job) { job.cancelled = false; syncButtons(); notice(error.message); }
  }
}
$('test-all').addEventListener('click', () => { void runTests(testCases.filter(item => item.scope !== '模型调用')); });
$('test-stop').addEventListener('click', () => { void cancelPending('tests'); });

$('refresh').addEventListener('click', refresh);
$('new-chat').addEventListener('click', resetChat);
const examplePicker = $('execute-example');
const exampleFields = ['message', 'input', 'schema'].map(name => $('execute-' + name));
let customExample;
for (const [id, { label }] of Object.entries(executeExamples)) examplePicker.add(new Option(label, id));
examplePicker.add(new Option('自定义', ''));
function loadExample() {
  const example = executeExamples[examplePicker.value];
  const values = example ? [example.message, pretty(example.input), pretty(example.schema)] : customExample;
  if (values) exampleFields.forEach((field, index) => { field.value = values[index]; field.scrollTop = 0; });
  if (example && $('execute-files').files.length) {
    $('execute-files').value = '';
    $('file-fields').replaceChildren();
    updateAttachmentCount('execute');
  }
  $('execute-form').scrollTop = 0;
  showAwaiting('execute');
  $('execute-output').textContent = '等待执行';
}
examplePicker.addEventListener('change', loadExample);
for (const field of exampleFields) {
  field.addEventListener('input', () => {
    examplePicker.value = '';
    customExample = exampleFields.map(input => input.value);
  });
}
loadExample();
$('execute-files').addEventListener('change', () => {
  $('file-fields').replaceChildren(...[...$('execute-files').files].map((file, index) => {
    const label = document.createElement('label');
    label.textContent = file.name;
    const input = document.createElement('input');
    input.id = 'field-' + index;
    input.value = 'file' + (index + 1);
    input.required = true;
    label.append(input);
    return label;
  }));
});
for (const role of ['query', 'execute']) $(role + '-agent').addEventListener('change', async event => {
  const agentKey = event.currentTarget.value;
  if (agentSelections[role] === agentKey) return;
  agentSelections[role] = agentKey;
  if (role === 'query') resetChat();
  refreshing = true;
  syncButtons();
  notice();
  try { await loadAgent(agentKey); }
  catch (error) { notice(error.message); }
  finally {
    syncComposerAgents();
    refreshing = false;
    syncButtons();
  }
});
for (const page of work) {
  $(page + '-files').addEventListener('change', () => updateAttachmentCount(page));
  $(page + '-form').addEventListener('submit', event => { event.preventDefault(); void run(page); });
  document.querySelector(`[data-view="${page}"] [data-cancel]`).addEventListener('click', () => { void cancelPending(page); });
}
navigate();
void refresh();
void loadAbout();
