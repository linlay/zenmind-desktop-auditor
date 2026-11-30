const $ = id => document.getElementById(id);
const entries = new Map();
const maxEntries = 120;
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
let selectedId;

const dialog = $('call-history');
const list = $('history-entries');
const filter = $('history-source');
const detail = $('history-detail');

function status(entry) {
  if (entry.error) return entry.error;
  if (!entry.end) return '调用中';
  const { exitCode, exitSignal, elapsedMs, outcome } = entry.end;
  return [outcome, exitCode == null ? '' : '退出码 ' + exitCode, exitSignal, elapsedMs + ' ms'].filter(Boolean).join(' · ');
}

function block(label, content) {
  const title = document.createElement('h4');
  title.textContent = label;
  const pre = document.createElement('pre');
  pre.textContent = content || '—';
  detail.append(title, pre);
}

function renderDetail(entry, resetScroll = false) {
  detail.replaceChildren();
  if (resetScroll) detail.scrollTop = 0;
  if (!entry) return;
  const heading = document.createElement('h3');
  heading.textContent = entry.title;
  const meta = document.createElement('p');
  meta.textContent = clock.format(entry.time) + ' · ' + status(entry);
  detail.append(heading, meta);
  const { invocation } = entry;
  if (invocation) {
    block('程序', invocation.program);
    block('argv', JSON.stringify(invocation.argv, null, 2));
    if (invocation.stdin !== undefined) block('stdin', invocation.stdin);
    if (invocation.inputJson !== undefined) block('--input-file 内容', invocation.inputJson);
    if (invocation.schemaJson !== undefined) block('--output-schema 内容', invocation.schemaJson);
  } else {
    const note = document.createElement('p');
    note.textContent = entry.end || entry.error ? '未收到 CLI 启动参数。' : '等待 CLI 启动参数。';
    detail.append(note);
  }
  if (entry.identity && Object.keys(entry.identity).length) block('Agent / Chat / Run', JSON.stringify(entry.identity, null, 2));
  if (entry.end) {
    block('stdout', entry.end.stdout);
    block('stderr', entry.end.stderr);
  }
}

function select(entry) {
  selectedId = entry?.id;
  for (const button of list.querySelectorAll('button')) {
    if (button.dataset.callId === selectedId) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  renderDetail(entry, true);
}

function render({ resetScroll = false, missing = false } = {}) {
  if (!dialog.open) return;
  const visible = [...entries.values()].reverse().filter(entry => !filter.value || entry.source === filter.value);
  const selected = visible.find(entry => entry.id === selectedId) ?? visible[0];
  selectedId = selected?.id;
  const focus = list.contains(document.activeElement) && document.activeElement.dataset.callId;
  list.replaceChildren(...visible.map(entry => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const name = document.createElement('span');
    const info = document.createElement('small');
    button.type = 'button';
    button.className = 'history-entry';
    button.dataset.callId = entry.id;
    if (entry.id === selectedId) button.setAttribute('aria-current', 'true');
    name.textContent = entry.title;
    info.textContent = clock.format(entry.time) + ' · ' + status(entry);
    button.append(name, info);
    button.addEventListener('click', () => select(entry));
    item.append(button);
    return item;
  }));
  if (focus) [...list.querySelectorAll('button')].find(button => button.dataset.callId === focus)?.focus({ preventScroll: true });
  $('history-empty').hidden = visible.length > 0;
  renderDetail(missing ? null : selected, resetScroll);
  if (missing) {
    const note = document.createElement('p');
    note.textContent = '这条记录已超出本次会话的保留范围。';
    detail.append(note);
  }
}

export function openHistory({ id, source = '' } = {}) {
  filter.value = source;
  selectedId = id;
  if (!dialog.open) dialog.showModal();
  render({ resetScroll: true, missing: Boolean(id && !entries.has(id)) });
  list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
}

export function beginCall(id, source, title, agentKey) {
  const entry = { id, source, title, time: new Date(), identity: agentKey ? { agentKey } : null };
  entries.set(id, entry);
  if (entries.size > maxEntries) entries.delete(entries.keys().next().value);
  render();
  return entry;
}

export function updateCall(entry, changes) {
  Object.assign(entry, changes);
  render();
}

$('open-history').addEventListener('click', () => openHistory());
$('execute-history').addEventListener('click', () => openHistory({ source: 'execute' }));
filter.addEventListener('change', () => { selectedId = undefined; render({ resetScroll: true }); });
