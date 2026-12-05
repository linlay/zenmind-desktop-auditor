function panelFor(toolbar, name) {
  const dialog = document.createElement('dialog');
  dialog.className = 'composer-dialog';
  const heading = document.createElement('h3');
  heading.id = toolbar.id + '-' + (name === '技能' ? 'skills' : 'cli');
  heading.textContent = name;
  dialog.setAttribute('aria-labelledby', heading.id);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'composer-action';
  button.setAttribute('aria-haspopup', 'dialog');
  button.textContent = name;
  button.addEventListener('click', () => dialog.showModal());

  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭';
  close.addEventListener('click', () => dialog.close());
  const header = document.createElement('div');
  header.className = 'composer-dialog-header';
  header.append(heading, close);
  const body = document.createElement('div');
  body.className = 'composer-dialog-body';
  body.dataset.scroll = '';
  dialog.append(header, body);
  toolbar.append(button);
  document.body.append(dialog);
  return { button, body };
}

function skillsPanel(toolbar) {
  const { button, body } = panelFor(toolbar, '技能');
  const mode = document.createElement('fieldset');
  mode.className = 'skill-modes';
  const legend = document.createElement('legend');
  legend.className = 'sr-only';
  legend.textContent = '技能选择模式';
  mode.append(legend);
  for (const [value, text] of [['default', '跟随智能体'], ['none', '不使用'], ['selected', '自选']]) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = toolbar.id + '-mode';
    radio.value = value;
    radio.checked = value === 'default';
    label.append(radio, document.createTextNode(text));
    mode.append(label);
  }

  const choices = document.createElement('div');
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = '按名称或 Key 搜索';
  search.setAttribute('aria-label', '搜索技能');
  const list = document.createElement('div');
  list.className = 'skill-choices';
  const empty = document.createElement('p');
  const note = document.createElement('p');
  choices.append(search, list, empty);
  body.append(mode, note, choices);
  const modeValue = () => mode.querySelector(':checked').value;
  const checked = () => [...list.querySelectorAll('input:checked')].map(input => input.value);
  function updateSummary() {
    const value = modeValue();
    choices.hidden = value !== 'selected';
    button.textContent = value === 'selected' ? '技能 · ' + checked().length + ' 项' :
      value === 'none' ? '技能 · 关闭' : '技能';
  }
  function filter() {
    const query = search.value.trim().toLocaleLowerCase();
    for (const label of list.children) label.hidden = !label.textContent.toLocaleLowerCase().includes(query);
    empty.hidden = [...list.children].some(label => !label.hidden);
    empty.textContent = '没有匹配的技能。';
  }
  mode.addEventListener('change', updateSummary);
  list.addEventListener('change', updateSummary);
  search.addEventListener('input', filter);
  let currentDetail;
  function setAgent(detail) {
    if (currentDetail === detail) return;
    const sameAgent = detail && currentDetail?.agentKey === detail.agentKey;
    const previous = sameAgent ? new Set(checked()) : new Set();
    if (!sameAgent) mode.querySelector('[value=default]').checked = true;
    currentDetail = detail;
    button.disabled = detail?.engine !== 'native';
    const entries = new Map();
    for (const id of [...(detail?.skills ?? []), ...Object.values(detail?.connectorSkills ?? {}).flat()]) entries.set(id, id);
    for (const { id, displayName } of detail?.selectableSkills ?? []) entries.set(id, displayName || id);
    mode.querySelector('[value=selected]').disabled = entries.size === 0;
    if (!entries.size && modeValue() === 'selected') mode.querySelector('[value=default]').checked = true;
    note.textContent = entries.size
      ? '自选技能只用于本次调用。'
      : '当前智能体没有可选技能。';
    list.replaceChildren(...[...entries].map(([id, name]) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = id;
      input.checked = previous.has(id);
      const copy = document.createElement('span');
      copy.textContent = name;
      if (id !== name) {
        const key = document.createElement('small');
        key.textContent = id;
        copy.append(key);
      }
      label.append(input, copy);
      return label;
    }));
    search.value = '';
    filter();
    updateSummary();
  }
  setAgent(null);
  return { setAgent, read() {
    const value = modeValue();
    if (value === 'default' || button.disabled) return undefined;
    if (value === 'none') return [];
    const selected = checked();
    if (!selected.length) throw Error('请选择至少一个技能，或选择不使用技能。');
    return selected;
  } };
}

const levels = { default: 'Platform 默认档位', ask_for_approval: '需要时询问', auto_approve: '自动批准', full_access: '完全访问' };
const states = { true: '开启', false: '关闭' };

function cliPanel(toolbar, page) {
  const { button, body } = panelFor(toolbar, 'CLI 配置');
  const fields = [
    ['timeout', '超时（秒）', '--timeout', 'number'],
    ['requestId', '请求 ID', '--request-id', 'text'],
    ['accessLevel', '审批档位', '--access-level', levels],
    ...(page === 'execute' ? [] : [
      ['model', '模型 Key', '--model', 'text'],
      ['planning', '规划模式', '--planning', states],
      ['editing', '编辑模式', '--editing', states]
    ])
  ];
  const grid = document.createElement('div');
  grid.className = 'form-grid';
  const controls = new Map();
  for (const [key, title, flag, type] of fields) {
    const label = optionLabel(title, flag);
    const input = document.createElement(typeof type === 'string' ? 'input' : 'select');
    input.dataset.option = key;
    if (typeof type === 'string') {
      input.type = type;
      input.placeholder = key === 'timeout' ? '300' : key === 'model' ? '智能体默认模型' : '自动生成';
      if (type === 'number') { input.min = '1'; input.max = '300'; }
    } else {
      input.add(new Option('跟随默认', ''));
      for (const [value, text] of Object.entries(type)) input.add(new Option(text, value));
    }
    label.append(input);
    grid.append(label);
    controls.set(key, input);
  }

  const reference = optionLabel('引用 JSON', '--references');
  const refs = document.createElement('textarea');
  refs.dataset.option = 'references';
  refs.rows = 3;
  refs.spellcheck = false;
  refs.className = 'json-field';
  refs.placeholder = '[{"type":"skill","id":"example"}]';
  const hint = document.createElement('small');
  hint.textContent = '支持 skill、kbase 和当前智能体所属的 Chat。';
  reference.append(refs, hint);
  controls.set('references', refs);
  body.append(grid, reference);
  body.addEventListener('input', () => {
    const count = [...controls.values()].filter(input => input.value.trim()).length;
    button.textContent = count ? 'CLI 配置 · ' + count + ' 项' : 'CLI 配置';
  });
  return () => {
    const options = {};
    for (const [key, input] of controls) {
      const value = input.value.trim();
      if (!value) continue;
      if (key === 'references') {
        try { options.references = JSON.parse(value); } catch { throw Error('引用须为有效的 JSON 数组。'); }
        if (!Array.isArray(options.references)) throw Error('引用须为有效的 JSON 数组。');
      } else if (key === 'timeout') {
        const timeout = Number(value);
        if (!Number.isInteger(timeout) || timeout < 1 || timeout > 300) throw Error('超时须为 1 到 300 秒的整数。');
        options.timeout = timeout;
      } else if (key === 'planning' || key === 'editing') options[key] = value === 'true';
      else options[key] = value;
    }
    return options;
  };
}

function optionLabel(title, flag) {
  const label = document.createElement('label');
  const name = document.createElement('span');
  name.textContent = title + ' ';
  const code = document.createElement('code');
  code.textContent = flag;
  name.append(code);
  label.append(name);
  return label;
}

export function setupComposerOptions(toolbar, page) {
  const skills = skillsPanel(toolbar);
  return { setAgent: skills.setAgent, readSkills: skills.read, readOptions: cliPanel(toolbar, page) };
}
