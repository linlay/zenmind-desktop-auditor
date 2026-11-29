const toolFields = {
  image_generate: { prompt: '提示词', size: '图片尺寸' },
  vision_recognize: { image: '图片文件', mode: '识别模式', prompt: '识别提示（可选）' },
  speech_generate: { text: '朗读文本', voice: '声音', format: '音频格式' }
};
const optionKeys = { size: 'sizes', mode: 'modes', voice: 'voices', format: 'formats' };
const mediaKinds = { image_generate: 'image', speech_generate: 'audio' };
const imageBytes = 16 * 1024 * 1024;
const mediaLimits = { image: imageBytes, audio: 24 * 1024 * 1024 };
const imageTypes = ['image/png', 'image/jpeg', 'image/gif'];
const nonempty = value => typeof value === 'string' && !!value.trim();
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const isTool = name => typeof name === 'string' && Object.hasOwn(toolFields, name);

export function validToolList(value) {
  return Array.isArray(value?.items) && value.items.every(item =>
    isTool(item?.toolName) && nonempty(item.label) && nonempty(item.description) &&
    (item.options === undefined || isObject(item.options) &&
      Object.values(item.options).every(values => Array.isArray(values) && values.every(nonempty)))) &&
    new Set(value.items.map(item => item.toolName)).size === value.items.length;
}

export function toolInputProblem(input, list) {
  if (!list) return '请先在当前通道运行 tool.list，读取实际可用的工具。';
  const item = list.items.find(item => item.toolName === input?.toolName);
  if (!item) return '请从当前通道返回的目录选择工具。';
  const fields = input.arguments;
  if (input.toolName === 'image_generate' && !nonempty(fields.prompt)) return '请输入图片提示词。';
  if (input.toolName === 'speech_generate' && !nonempty(fields.text)) return '请输入朗读文本。';
  if (input.toolName === 'vision_recognize') {
    if (!(fields.image instanceof Blob) || !fields.image.size) return '请选择 PNG、JPEG 或 GIF 图片。';
    if (fields.image.type && !['application/octet-stream', ...imageTypes].includes(fields.image.type)) return '当前识别支持 PNG、JPEG 或 GIF。';
    if (fields.image.size > imageBytes) return '图片不能超过 16 MiB。';
  }
  for (const [field, key] of Object.entries(optionKeys)) {
    if (fields[field] !== undefined && !item.options?.[key]?.includes(fields[field])) return '请选择 tool.list 返回的可用选项。';
  }
  return '';
}

export function validToolResult(value, toolName) {
  if (!nonempty(value?.callId)) return false;
  const kind = mediaKinds[toolName];
  if (!kind) return toolName === 'vision_recognize' && typeof value.text === 'string' &&
    (value.truncated === undefined || typeof value.truncated === 'boolean');
  const media = value[kind];
  return media instanceof Blob && media.size > 0 && media.size <= mediaLimits[kind] &&
    media.type.startsWith(kind + '/');
}

export function toolRequestSummary(input) {
  const { image, ...fields } = input.arguments;
  return { toolName: input.toolName, arguments: { ...fields, ...(image ? { image: { byteLength: image.size, mimeType: image.type } } : {}) } };
}

export async function invokeBackendTool(input, { signal, allowSideEffects }) {
  const { image, ...fields } = input.arguments;
  const body = new FormData();
  body.set('input', JSON.stringify({ toolName: input.toolName, arguments: fields }));
  body.set('allowSideEffects', String(allowSideEffects));
  if (image) body.set('image', image);
  const response = await fetch('/api/backend-tool', {
    method: 'POST', body, signal, credentials: 'omit', redirect: 'error', headers: { 'X-Bridge-Lab': '1' }
  });
  const mimeType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (mimeType === 'application/json') {
    const payload = await response.json();
    if (response.ok && payload.ok) return payload.result;
    throw Object.assign(Error(payload.error?.message || '后端工具调用失败'), payload.error);
  }
  const kind = mediaKinds[input.toolName];
  if (!response.ok || !kind || !mimeType?.startsWith(kind + '/')) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(Error('后端工具响应类型无效'), { code: 'invalid_response' });
  }
  const callId = response.headers.get('x-bridge-lab-call-id');
  if (!callId) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(Error('后端工具响应缺少 callId'), { code: 'invalid_response' });
  }
  // The managed backend SDK bounds the bytes before returning the response.
  return { callId, [kind]: await response.blob() };
}

function element(tag, text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

export function createToolForm(onChange, loadTools) {
  const form = element('div');
  const load = element('button', '加载工具列表');
  load.type = 'button';
  load.onclick = loadTools;
  const toolbar = element('div');
  toolbar.className = 'button-row';
  toolbar.append(load);
  const choice = element('select');
  choice.id = 'tool-choice';
  const choiceLabel = element('label', '可用工具');
  choiceLabel.htmlFor = choice.id;
  const fields = element('div');
  const preview = element('div');
  preview.id = 'tool-preview';
  preview.className = 'tool-preview';
  preview.hidden = true;
  form.append(toolbar, choiceLabel, choice, fields);

  let list, channel;
  const controls = new Map();
  const media = new Map();

  function renderFields() {
    controls.clear();
    fields.replaceChildren();
    const selected = list?.items.find(item => item.toolName === choice.value);
    if (!selected) return;
    const description = element('p', selected.description);
    description.className = 'hint';
    fields.append(description);
    for (const [name, labelText] of Object.entries(toolFields[selected.toolName])) {
      const optionKey = optionKeys[name];
      const options = optionKey && selected.options?.[optionKey];
      if (optionKey && !options?.length) continue;
      const label = element('label', labelText);
      const control = element(options ? 'select' : name === 'image' ? 'input' : 'textarea');
      control.id = 'tool-' + name;
      if (options) {
        if (name !== 'mode' || options.includes('describe')) {
          const defaultOption = element('option', '使用部署默认值');
          defaultOption.value = '';
          control.append(defaultOption);
        }
        control.append(...options.map(value => {
          const option = element('option', value);
          option.value = value;
          return option;
        }));
      } else if (name === 'image') {
        control.type = 'file';
        control.accept = imageTypes.join(',');
      } else {
        control.rows = 3;
      }
      control.addEventListener('input', onChange);
      label.htmlFor = control.id;
      controls.set(name, control);
      fields.append(label, control);
    }
  }
  choice.onchange = () => { renderFields(); onChange(); };

  function renderPreview() {
    const result = media.get(channel);
    preview.replaceChildren();
    preview.hidden = !result;
    if (!result) return;
    const output = element(result.kind === 'image' ? 'img' : 'audio');
    if (result.kind === 'image') output.alt = '工具生成的图片';
    else {
      output.controls = true;
      output.preload = 'metadata';
    }
    output.src = result.url;
    preview.append(output);
  }

  function clearPreview(target) {
    const result = media.get(target);
    if (!result) return;
    URL.revokeObjectURL(result.url);
    media.delete(target);
    if (target === channel) renderPreview();
  }

  return {
    form, preview, load,
    render(nextList, nextChannel) {
      if (nextChannel === channel && nextList === list) return;
      const remembered = nextChannel === channel ? choice.value : '';
      channel = nextChannel;
      list = nextList;
      const placeholder = element('option', list?.items.length ? '选择工具' : list ? '当前部署没有可用工具' : '尚未读取工具列表');
      placeholder.value = '';
      choice.replaceChildren(placeholder, ...(list?.items || []).map(item => {
        const option = element('option', item.label + ' · ' + item.toolName);
        option.value = item.toolName;
        return option;
      }));
      choice.value = list?.items.some(item => item.toolName === remembered) ? remembered : '';
      choice.disabled = !list?.items.length;
      renderFields();
      renderPreview();
    },
    input() {
      const values = {};
      for (const [name, control] of controls) {
        const value = name === 'image' ? control.files[0] : control.value;
        if (typeof value === 'string' ? value.trim() : value) values[name] = value;
      }
      return { toolName: choice.value, arguments: values };
    },
    clearPreview,
    summarize(value, toolName, target) {
      const kind = mediaKinds[toolName];
      if (!kind) return value;
      clearPreview(target);
      const blob = value[kind];
      media.set(target, { kind, url: URL.createObjectURL(blob) });
      if (target === channel) renderPreview();
      return { callId: value.callId, media: { kind, mimeType: blob.type, byteLength: blob.size } };
    },
    dispose() { for (const target of media.keys()) clearPreview(target); }
  };
}
