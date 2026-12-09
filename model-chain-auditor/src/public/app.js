const state = {
  job: null,
  // 活动中的审计任务：jobId -> { timer, singleModelKey }。支持全量审计与单模型重测并行。
  activeJobs: new Map(),
  config: null,
  report: null,
  catalog: null,
  // 全量审计的结果（流式 partialResults 或最终 report.results），作为卡片展示基准。
  fullResults: [],
  // 单模型重测结果：modelKey -> items；优先于全量结果显示在该模型卡片上。
  singleResults: new Map(),
  // 模型卡片渲染引用：modelKey -> DOM / chips / 结果区 / 元信息
  catalogCards: new Map(),
  catalogChipEls: new Map(),
  catalogResultEls: new Map(),
  catalogMeta: new Map(),
  lastHistoryRefreshJobId: "",
  // 目录浏览器弹窗状态
  dirPicker: { path: "", parent: "", busy: false }
};

const elements = {
  platformUrl: document.querySelector("#platformUrl"),
  agentKey: document.querySelector("#agentKey"),
  dataHome: document.querySelector("#dataHome"),
  tokenFile: document.querySelector("#tokenFile"),
  temporaryToken: document.querySelector("#temporaryToken"),
  timeoutMs: document.querySelector("#timeoutMs"),
  maxConcurrency: document.querySelector("#maxConcurrency"),
  auditChatsVisible: document.querySelector("#auditChatsVisible"),
  tokenState: document.querySelector("#tokenState"),
  connectionHint: document.querySelector("#connectionHint"),
  saveConfigButton: document.querySelector("#saveConfigButton"),
  pickDataHomeButton: document.querySelector("#pickDataHomeButton"),
  discoverButton: document.querySelector("#discoverButton"),
  startButton: document.querySelector("#startButton"),
  stopButton: document.querySelector("#stopButton"),
  discoverySummary: document.querySelector("#discoverySummary"),
  lastDiscovery: null,
  catalogList: document.querySelector("#catalogList"),
  catalogCount: document.querySelector("#catalogCount"),
  catalogHint: document.querySelector("#catalogHint"),
  discoveryWarnings: document.querySelector("#discoveryWarnings"),
  statusBadge: document.querySelector("#statusBadge"),
  phaseLabel: document.querySelector("#phaseLabel"),
  phaseMessage: document.querySelector("#phaseMessage"),
  progressLabel: document.querySelector("#progressLabel"),
  progressPercent: document.querySelector("#progressPercent"),
  progressTrack: document.querySelector("#progressTrack"),
  progressBar: document.querySelector("#progressBar"),
  summaryGrid: document.querySelector("#summaryGrid"),
  reportBand: document.querySelector("#reportBand"),
  reportAppVersion: document.querySelector("#reportAppVersion"),
  activityList: document.querySelector("#activityList"),
  reportPath: document.querySelector("#reportPath"),
  copyButton: document.querySelector("#copyButton"),
  exportButton: document.querySelector("#exportButton"),
  historyList: document.querySelector("#historyList"),
  refreshHistoryButton: document.querySelector("#refreshHistoryButton"),
  resultDialog: document.querySelector("#resultDialog"),
  resultDialogTitle: document.querySelector("#resultDialogTitle"),
  resultDialogMeta: document.querySelector("#resultDialogMeta"),
  resultDialogStatus: document.querySelector("#resultDialogStatus"),
  resultDialogBody: document.querySelector("#resultDialogBody"),
  closeResultDialog: document.querySelector("#closeResultDialog"),
  dirPickerDialog: document.querySelector("#dirPickerDialog"),
  dirPickerPath: document.querySelector("#dirPickerPath"),
  dirPickerList: document.querySelector("#dirPickerList"),
  dirPickerUp: document.querySelector("#dirPickerUp"),
  dirPickerHome: document.querySelector("#dirPickerHome"),
  dirPickerHomeLabel: document.querySelector("#dirPickerHomeLabel"),
  dirPickerError: document.querySelector("#dirPickerError"),
  dirPickerClose: document.querySelector("#dirPickerClose"),
  dirPickerCancel: document.querySelector("#dirPickerCancel"),
  dirPickerConfirm: document.querySelector("#dirPickerConfirm"),
  dirPickerUseNative: document.querySelector("#dirPickerUseNative")
};

// 思考强度档位：低 / 中 / 高 / 超高 / 最高
const EFFORT_ORDER = ["LOW", "MEDIUM", "HIGH", "XHIGH", "MAX"];
const EFFORT_LABELS = { LOW: "低", MEDIUM: "中", HIGH: "高", XHIGH: "超高", MAX: "最高" };

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    ...options
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();
  if (!response.ok) {
    throw new Error(payload?.error || payload || `HTTP ${response.status}`);
  }
  return payload;
}

function connectionPayload() {
  return {
    platformUrl: elements.platformUrl.value.trim(),
    agentKey: elements.agentKey.value.trim(),
    dataHome: elements.dataHome.value.trim(),
    tokenFile: elements.tokenFile.value.trim(),
    token: elements.temporaryToken.value.trim(),
    timeoutMs: Number(elements.timeoutMs.value),
    maxConcurrency: Number(elements.maxConcurrency.value) || 30,
    auditChatsVisible: elements.auditChatsVisible.checked,
    keepProbeChats: elements.auditChatsVisible.checked
  };
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function formatTime(value) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(date);
}

function statusMeta(status) {
  switch (status) {
    case "completed":
    case "passed":
      return { label: "通过", className: "pass" };
    case "failed":
      return { label: "失败", className: "fail" };
    case "blocked":
    case "canceled":
      return { label: "已取消", className: "warn" };
    case "running":
      return { label: "运行中", className: "running" };
    case "queued":
      return { label: "排队中", className: "running" };
    default:
      return { label: "等待开始", className: "idle" };
  }
}

function setStatus(status) {
  const meta = statusMeta(status);
  elements.statusBadge.textContent = meta.label;
  elements.statusBadge.className = `status-badge ${meta.className}`;
}

function setProgress(percent, label = "") {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  elements.progressPercent.textContent = `${value}%`;
  elements.progressBar.style.width = `${value}%`;
  elements.progressTrack.setAttribute("aria-valuenow", String(value));
  if (label) elements.progressLabel.textContent = label;
}

function setBusy(busy, label = "全量审计中") {
  const modelCount = state.catalog?.models?.length || 0;
  elements.startButton.disabled = busy;
  elements.startButton.querySelector("span").textContent = busy
    ? label
    : modelCount
      ? `开始审计${modelCount} 个模型`
      : "开始审计";
  elements.startButton.querySelector("use").setAttribute("href", busy ? "#i-loader" : "#i-play");
  elements.startButton.querySelector("svg").classList.toggle("spin", busy);
  elements.stopButton.hidden = !busy;
  elements.saveConfigButton.disabled = busy;
  elements.discoverButton.disabled = busy;
}

// 根据所有活动任务（全量 + 单模型重测）统一刷新忙碌状态与按钮文案。
function syncBusyState() {
  const entries = [...state.activeJobs.values()];
  const running = (entry) => ["queued", "running"].includes(entry.status);
  const anyFull = entries.some((entry) => !entry.singleModelKey && running(entry));
  const anySingle = entries.some((entry) => entry.singleModelKey && running(entry));
  if (anyFull) return setBusy(true, "全量审计中");
  if (anySingle) return setBusy(true, "重测中…");
  return setBusy(false);
}

function clearChildren(element) {
  element.replaceChildren();
}

function tokenSourceLabel(config) {
  if (!config?.tokenAvailable) return "Token 不可用";
  if (config.tokenSource === "desktop-local") {
    return config.dataHome ? "CuteJ 数据目录身份可用" : "本机 Desktop 身份可用";
  }
  if (config.tokenSource === "file") return "Token 文件可用";
  if (config.tokenSource === "environment") return "环境变量 Token 可用";
  if (config.tokenSource === "input") return "临时 Token 可用";
  return `Token 可用 · ${config.tokenSource || "unknown"}`;
}

function renderActivity(events = []) {
  clearChildren(elements.activityList);
  if (!events.length) {
    const empty = document.createElement("li");
    empty.className = "activity-empty";
    empty.textContent = "暂无执行记录";
    elements.activityList.append(empty);
    return;
  }
  for (const event of events.slice().reverse()) {
    const row = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = formatTime(event.at);
    const message = document.createElement("p");
    message.textContent = event.message;
    row.append(time, message);
    elements.activityList.append(row);
  }
}

function updateSummary(summary = {}) {
  const values = [
    summary.models || 0,
    summary.total || 0,
    summary.passed || 0,
    summary.failed || 0,
    summary.canceled || 0
  ];
  elements.summaryGrid.querySelectorAll("strong").forEach((element, index) => {
    element.textContent = String(values[index] || 0);
  });
}

function resultDetail(result) {
  return result.error
    ? `[${result.error.code}] ${result.error.message}`
    : result.response || "未返回内容";
}

function initialsOf(text) {
  const clean = String(text || "?")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const parts = clean.split(/\s+/u).filter(Boolean);
  if (parts.length > 1) {
    return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || "?";
}

function detailItem(label, value) {
  const item = document.createElement("div");
  item.className = "result-detail-item";
  const key = document.createElement("span");
  key.textContent = label;
  const content = document.createElement("strong");
  content.textContent = value || "--";
  item.append(key, content);
  return item;
}

function errorBlock(title, value) {
  const block = document.createElement("section");
  block.className = "result-error-block";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const pre = document.createElement("pre");
  pre.textContent = typeof value === "string"
    ? value
    : JSON.stringify(value, null, 2);
  block.append(heading, pre);
  return block;
}

function groupOverallStatus(items) {
  if (items.some((item) => item.status === "failed")) return "failed";
  if (items.some((item) => item.status === "canceled")) return "canceled";
  return "passed";
}

function groupResults(results) {
  if (!results.some((result) => Boolean(result.reasoningEffort))) {
    return results.map((result) => ({ ...result, items: [result] }));
  }
  const groups = new Map();
  for (const result of results) {
    const modelKey = result.modelKey || result.key;
    let group = groups.get(modelKey);
    if (!group) {
      group = {
        modelKey,
        modelName: result.modelName || result.name || modelKey,
        key: modelKey,
        name: result.modelName || result.name || modelKey,
        provider: result.provider || "",
        agentKey: result.agentKey,
        agentName: result.agentName,
        items: []
      };
      groups.set(modelKey, group);
    }
    group.items.push(result);
  }
  return [...groups.values()];
}

function modelKeyOf(model) {
  return model.modelKey || model.key;
}

function resultModelKey(result) {
  return result.modelKey || result.key;
}

function effortKeyOf(result) {
  return String(result.reasoningEffort || "").toUpperCase();
}

// 卡片展示某一模型的结果：优先单模型重测，其次全量审计结果。
function resultsForDisplay(modelKey) {
  if (state.singleResults.has(modelKey)) return state.singleResults.get(modelKey);
  return (state.fullResults || []).filter((result) => resultModelKey(result) === modelKey);
}

function isFullJobActive() {
  return [...state.activeJobs.values()]
    .some((entry) => !entry.singleModelKey && ["queued", "running"].includes(entry.status));
}

function isSingleJobActive(modelKey) {
  if (!modelKey) return false;
  return [...state.activeJobs.values()]
    .some((entry) => entry.singleModelKey === modelKey && ["queued", "running"].includes(entry.status));
}

function effortStatus(item) {
  if (!item) return { key: "idle", label: "待测" };
  const meta = statusMeta(item.status);
  return { key: meta.className, label: meta.label };
}

function effortRow(item) {
  const row = document.createElement("div");
  row.className = "effort-detail-row";
  const chip = document.createElement("span");
  chip.className = `effort-chip plain ${effortStatus(item).key}`;
  chip.textContent = item.reasoningEffortLabel || item.reasoningEffort || "--";
  const status = document.createElement("span");
  status.className = `result-status ${effortStatus(item).key}`;
  status.textContent = effortStatus(item).label;
  const latency = document.createElement("span");
  latency.className = "effort-detail-latency";
  latency.textContent = item.latencyMs == null ? "--" : `${item.latencyMs} ms`;
  const detail = document.createElement("span");
  detail.className = "effort-detail-text";
  detail.textContent = resultDetail(item);
  row.append(chip, status, latency, detail);
  return row;
}

function effortDetailRow(item) {
  const hasDetail = Boolean(item.error || item.response);
  if (!hasDetail) return effortRow(item);
  const row = effortRow(item);
  row.classList.add("expandable");
  const toggle = document.createElement("span");
  toggle.className = "effort-detail-toggle-hint";
  toggle.textContent = item.error ? "收起" : "展开";
  row.append(toggle);
  const detail = document.createElement("div");
  detail.className = "effort-detail-expanded";
  detail.hidden = true;
  if (item.error) {
    detail.append(
      errorBlock("错误信息", `[${item.error.code}] ${item.error.message}\nHTTP 状态：${item.error.status || "--"}`),
      errorBlock("上游诊断", item.error.data || {})
    );
  }
  if (item.response) detail.append(errorBlock("模型响应", item.response));
  const apply = (visible) => {
    detail.hidden = !visible;
    row.classList.toggle("open", visible);
    toggle.textContent = visible ? "收起" : "展开";
  };
  if (item.error) apply(true);
  row.addEventListener("click", () => apply(detail.hidden));
  const wrapper = document.createElement("div");
  wrapper.className = "effort-detail-entry";
  wrapper.append(row, detail);
  return wrapper;
}

function openResultDialog(entry) {
  const items = (Array.isArray(entry?.items) && entry.items.length)
    ? entry.items
    : [entry];
  const started = items.some((item) => Boolean(item.status));
  const overall = started ? groupOverallStatus(items) : "idle";
  const meta = statusMeta(overall);
  const first = items[0] || entry;
  const modelName = entry.modelName || entry.name || first.modelName || first.name || entry.key || first.key || "模型";
  const modelKey = entry.modelKey || entry.key || first.modelKey || first.key || "";
  const agentName = entry.agentName || first.agentName || entry.agentKey || first.agentKey || "";

  elements.resultDialogTitle.textContent = modelName;
  elements.resultDialogMeta.textContent = `${modelKey} · ${agentName}`;
  clearChildren(elements.resultDialogStatus);
  const status = document.createElement("span");
  status.className = `result-status ${meta.className}`;
  status.append(icon(overall === "passed" ? "check" : overall === "failed" ? "x" : "clock"));
  const statusText = document.createElement("span");
  statusText.textContent = meta.label;
  status.append(statusText);
  elements.resultDialogStatus.append(status);

  clearChildren(elements.resultDialogBody);
  const grid = document.createElement("div");
  grid.className = "result-detail-grid";
  grid.append(
    detailItem(
      "App 版本",
      `${state.report?.appName || "CuteJ"} ${state.report?.appVersion || "unknown"}`
    ),
    detailItem("供应商", entry.provider || first.provider),
    detailItem("智能体", `${agentName} (${entry.agentKey || first.agentKey})`),
    detailItem("思考强度", items.length > 1 ? `${items.length} 档` : first.reasoningEffortLabel || "--"),
    detailItem("临时会话清理", items.every((item) => item.cleanup?.ok !== false) ? "完成" : "部分失败")
  );
  elements.resultDialogBody.append(grid);

  if (items.length > 1) {
    const container = document.createElement("div");
    container.className = "effort-detail-list";
    const heading = document.createElement("h3");
    heading.textContent = "五档思考强度验证结果";
    container.append(heading);
    for (const item of items) container.append(effortDetailRow(item));
    elements.resultDialogBody.append(container);
  } else {
    const item = items[0];
    if (item.error) {
      elements.resultDialogBody.append(
        errorBlock("错误信息", `[${item.error.code}] ${item.error.message}\nHTTP 状态：${item.error.status || "--"}`),
        errorBlock("上游诊断", item.error.data || {})
      );
    }
    if (item.response) elements.resultDialogBody.append(errorBlock("模型响应", item.response));
  }
  if (!elements.resultDialog.open) elements.resultDialog.showModal();
}

function openResultDialogForModel(model) {
  const modelKey = modelKeyOf(model);
  const items = resultsForDisplay(modelKey);
  openResultDialog({
    modelKey,
    key: modelKey,
    modelName: model.name || modelKey,
    name: model.name || modelKey,
    provider: model.provider || "",
    agentKey: model.agentKey,
    agentName: model.agentName,
    items
  });
}

function summarizePartial(results) {
  const models = new Set((results || []).map((result) => result.modelKey || result.key));
  const summary = { models: models.size, total: results.length, passed: 0, failed: 0, canceled: 0 };
  for (const result of results || []) {
    if (result.status === "passed") summary.passed += 1;
    else if (result.status === "failed") summary.failed += 1;
    else if (result.status === "canceled") summary.canceled += 1;
  }
  return summary;
}

function modelPreviewText(items, totalEfforts, singleActive, overall) {
  if (singleActive) {
    const passed = items.filter((item) => item.status === "passed").length;
    return items.length
      ? `单独重测中：${items.length}/${totalEfforts} 档已测 · ${passed} 通过`
      : `单独重测中：等待第一个档位结果…`;
  }
  if (!items.length) return "尚未测试。点「开始审计」全量验证，或点「单独重测」仅重测该模型。";
  if (overall === "running") {
    const passed = items.filter((item) => item.status === "passed").length;
    const failed = items.filter((item) => item.status === "failed").length;
    return `${items.length}/${totalEfforts} 档已测 · ${passed} 通过${failed ? ` · ${failed} 失败` : ""} · 测试中`;
  }
  const passed = items.filter((item) => item.status === "passed").length;
  const failed = items.filter((item) => item.status === "failed").length;
  const canceled = items.filter((item) => item.status === "canceled").length;
  if (failed) return `${failed} 档思考强度失败${canceled ? `，${canceled} 档取消` : ""} · ${passed} 通过`;
  if (canceled) return `${canceled} 档取消 · ${passed} 通过`;
  return passed === totalEfforts
    ? "五档思考强度全部通过"
    : `${passed} 档通过`;
}

// 用结果就地更新已发现的模型卡片（不再渲染第二套结果卡片）。
function patchCatalogCards(onlyModelKey) {
  const keys = onlyModelKey && state.catalogCards.has(onlyModelKey)
    ? [onlyModelKey]
    : [...state.catalogCards.keys()];
  const totalEfforts = state.catalog?.reasoningEfforts?.length || EFFORT_ORDER.length;
  const fullJobActive = isFullJobActive();
  for (const modelKey of keys) {
    const card = state.catalogCards.get(modelKey);
    const chipEls = state.catalogChipEls.get(modelKey);
    const resultEls = state.catalogResultEls.get(modelKey);
    const metaInfo = state.catalogMeta.get(modelKey);
    if (!card || !chipEls || !resultEls || !metaInfo) continue;
    const items = resultsForDisplay(modelKey);
    const singleActive = isSingleJobActive(modelKey);
    const { supported } = metaInfo;

    // 五档思考强度 chips 就地更新
    const byEffort = new Map(items.map((item) => [effortKeyOf(item), item]));
    for (const effort of EFFORT_ORDER) {
      const chip = chipEls.get(effort);
      if (!chip) continue;
      const item = byEffort.get(effort);
      chip.classList.remove("pass", "fail", "warn", "idle", "running", "unsupported");
      if (item) {
        const meta = statusMeta(item.status);
        chip.classList.add(meta.className);
        chip.title = `${EFFORT_LABELS[effort] || effort}思考强度 · ${meta.label} · ${item.latencyMs == null ? "--" : `${item.latencyMs} ms`}`;
      } else {
        chip.classList.add("idle");
        if (!supported.has(effort)) chip.classList.add("unsupported");
        chip.title = supported.has(effort)
          ? `${EFFORT_LABELS[effort] || effort}思考强度 · 平台声明支持 · 待测试`
          : `${EFFORT_LABELS[effort] || effort}思考强度 · 平台未声明，审计仍会尝试`;
      }
    }

    // 整体状态
    let overall;
    if (singleActive) overall = "running";
    else if (!items.length) overall = "idle";
    else if (items.length < totalEfforts && fullJobActive) overall = "running";
    else overall = groupOverallStatus(items);
    const meta = statusMeta(overall);

    card.classList.remove("running", "fail", "pass", "idle", "warn");
    if (overall === "running") card.classList.add("running");
    else if (overall === "failed") card.classList.add("fail");
    else if (overall === "passed") card.classList.add("pass");
    card.title = items.length
      ? `点击查看 ${meta.label} 状态的各档思考强度详情`
      : "点击查看该模型各档思考强度详情";

    resultEls.statusBadge.className = `result-status ${meta.className}`;
    resultEls.statusBadge.textContent = meta.label;
    resultEls.preview.textContent = modelPreviewText(items, totalEfforts, singleActive, overall);

    if (singleActive) {
      resultEls.retestButton.disabled = true;
      resultEls.retestButton.textContent = "重测中…";
    } else {
      resultEls.retestButton.disabled = false;
      resultEls.retestButton.textContent = "单独重测";
    }
  }
}

function renderReport(report) {
  state.report = report || null;
  state.fullResults = report?.results || [];
  elements.reportAppVersion.textContent = report
    ? `${report.appName || "CuteJ"} ${report.appVersion || "unknown"}`
    : "App 版本 --";
  updateSummary(report?.summary);
  elements.copyButton.disabled = !report;
  elements.exportButton.disabled = !report;
  elements.reportPath.textContent = report?.reportFiles?.markdown || "";
  elements.reportPath.title = report?.reportFiles?.markdown || "";
  if (report) {
    const agentName = report.defaultAgentName || report.defaultAgentKey || "cutej";
    const modelCount = report.summary?.models || 0;
    const effortCount = report.reasoningEfforts?.length || 5;
    elements.discoverySummary.textContent =
      `默认智能体：${agentName}（${report.defaultAgentKey || "cutej"}） · 扫描 ${report.agentsScanned} 个智能体，发现 ${modelCount} 个模型（${report.summary?.total || 0} 项测试，每模型 ${effortCount} 档思考强度）。`;
    // 用报告中的模型列表重建卡片，并直接把结果覆盖到卡片上。
    const hasModelList = Array.isArray(report.models) && report.models.length;
    const hasResults = Array.isArray(report.results) && report.results.length;
    if (hasModelList) {
      state.catalog = {
        models: report.models,
        reasoningEfforts: report.reasoningEfforts || EFFORT_ORDER.map((key) => ({ key, label: EFFORT_LABELS[key] }))
      };
      renderCatalog(state.catalog);
      syncBusyState();
    } else if (hasResults) {
      const groups = groupResults(report.results);
      const models = groups.map((group) => ({
        key: group.modelKey || group.key,
        name: group.modelName || group.name || group.modelKey || group.key,
        provider: group.provider || "",
        agentKey: group.agentKey,
        agentName: group.agentName,
        supportedEfforts: []
      }));
      state.catalog = {
        models,
        reasoningEfforts: report.reasoningEfforts || EFFORT_ORDER.map((key) => ({ key, label: EFFORT_LABELS[key] }))
      };
      renderCatalog(state.catalog);
      syncBusyState();
    }
  }
  patchCatalogCards();
}

function renderJob(job) {
  if (job.options?.singleModelKey) {
    renderSingleJob(job);
  } else {
    renderFullJob(job);
  }
  if (
    job.report &&
    !["running", "queued"].includes(job.status) &&
    state.lastHistoryRefreshJobId !== job.id
  ) {
    state.lastHistoryRefreshJobId = job.id;
    void loadHistory();
  }
}

function renderFullJob(job) {
  state.job = job;
  setStatus(job.status);
  syncBusyState();
  elements.phaseLabel.textContent = job.status === "completed"
    ? "全量审计完成"
    : job.status === "running"
      ? "正在逐项验证"
      : job.status === "queued"
        ? "等待开始"
        : job.status === "blocked"
          ? "审计已停止"
          : "审计失败";
  elements.phaseMessage.textContent = job.message || "等待状态更新";
  elements.progressLabel.textContent = job.message || "等待状态更新";
  setProgress(job.percent);
  renderActivity(job.events || []);
  if (job.report) {
    renderReport(job.report);
  } else {
    state.fullResults = job.partialResults || [];
    updateSummary(summarizePartial(state.fullResults));
    // 结果直接更新到已发现的模型卡片上
    patchCatalogCards();
  }
}

function renderSingleJob(job) {
  const modelKey = String(job.options.singleModelKey || "");
  const metaInfo = state.catalogMeta.get(modelKey);
  const modelName = metaInfo?.model?.name || modelKey;
  const items = job.report ? (job.report.results || []) : (job.partialResults || []);
  state.singleResults.set(modelKey, items);
  const fullRunning = isFullJobActive();
  // 若全量审计在跑，顶部状态条保持显示全量审计；否则单模型重测接管顶部状态。
  if (!fullRunning) {
    state.job = job;
    setStatus(job.status);
    syncBusyState();
    elements.phaseLabel.textContent = job.status === "completed"
      ? `重测完成：${modelName}`
      : job.status === "running"
        ? `正在重测模型 ${modelName}`
        : job.status === "queued"
          ? "等待重测"
          : job.status === "blocked"
            ? "重测已停止"
            : "重测失败";
    elements.phaseMessage.textContent = job.message || "等待状态更新";
    elements.progressLabel.textContent = job.message || "等待状态更新";
    setProgress(job.percent);
    renderActivity((job.events || []).slice(-8));
  }
  if (!fullRunning) {
    updateSummary(job.report ? job.report.summary : summarizePartial(items));
    if (job.report) {
      state.report = job.report;
      elements.reportPath.textContent = job.report?.reportFiles?.markdown || "";
      elements.reportPath.title = job.report?.reportFiles?.markdown || "";
      elements.copyButton.disabled = false;
      elements.exportButton.disabled = false;
    }
  }
  // 只更新该模型的卡片
  patchCatalogCards(modelKey);
}

function initPolling(jobId, singleModelKey, status = "running") {
  if (state.activeJobs.has(jobId)) return;
  state.activeJobs.set(jobId, { timer: null, singleModelKey: singleModelKey || "", status });
  void pollJob(jobId);
}

function stopPolling(jobId) {
  const entry = state.activeJobs.get(jobId);
  if (!entry) return;
  if (entry.timer) clearTimeout(entry.timer);
  state.activeJobs.delete(jobId);
}

function stopAllPolling() {
  for (const jobId of [...state.activeJobs.keys()]) stopPolling(jobId);
}

async function pollJob(jobId) {
  const entry = state.activeJobs.get(jobId);
  if (!entry) return;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  try {
    const payload = await api(`/api/runs/${jobId}`);
    entry.status = payload.job.status;
    renderJob(payload.job);
    const current = state.activeJobs.get(jobId);
    if (current && ["running", "queued"].includes(payload.job.status)) {
      current.timer = setTimeout(() => void pollJob(jobId), 800);
    } else {
      stopPolling(jobId);
    }
  } catch (error) {
    elements.connectionHint.textContent = error.message;
    const current = state.activeJobs.get(jobId);
    if (current) {
      current.timer = setTimeout(() => void pollJob(jobId), 1500);
    }
  }
}

// 按运行平台回填数据目录默认值（页面布局各平台保持一致）。
// macOS 数据目录固定 ~/.cutej：未自定义时回填默认值供查看，仍可手动修改。
function applyPlatform(platform) {
  if (platform === "darwin" && !elements.dataHome.value.trim()) {
    elements.dataHome.value = "~/.cutej";
  }
}

async function loadConfig() {
  try {
    const payload = await api("/api/config");
    state.config = payload.config;
    elements.platformUrl.value = payload.config.platformUrl || "";
    elements.agentKey.value = payload.config.agentKey || "cutej";
    elements.dataHome.value = payload.config.dataHome || "";
    elements.tokenFile.value = payload.config.tokenFile || "";
    elements.timeoutMs.value = String(payload.config.timeoutMs || 120000);
    elements.maxConcurrency.value = String(payload.config.maxConcurrency || 30);
    applyPlatform(payload.config.platform || "");
    elements.auditChatsVisible.checked =
      payload.config.auditChatsVisible !== false && payload.config.keepProbeChats !== false;
    elements.tokenState.textContent = tokenSourceLabel(payload.config);
    elements.tokenState.classList.toggle("available", payload.config.tokenAvailable);
    elements.tokenState.title = payload.config.tokenIssue || "";
    elements.connectionHint.textContent = payload.config.tokenAvailable
      ? (payload.config.tokenSource === "desktop-local"
        ? (payload.config.dataHome
          ? `已从 CuteJ 数据目录读取 Desktop 本地身份，临时 Token 和 Token 文件可留空。`
          : "已自动读取本机 Desktop 本地身份，临时 Token 和 Token 文件可留空。")
        : payload.config.tokenFileAvailable
          ? "已检测到备用 Token 文件。"
          : "Token 可用。")
      : (payload.config.tokenIssue
        ? `Token 不可用：${payload.config.tokenIssue}`
        : "未检测到本机 Desktop 身份或备用 Token 文件。");
  } catch (error) {
    elements.connectionHint.textContent = error.message;
  }
}

function renderHistory(reports = []) {
  clearChildren(elements.historyList);
  if (!reports.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "暂无历史审计记录。";
    elements.historyList.append(empty);
    return;
  }
  for (const report of reports) {
    const meta = statusMeta(report.status === "PASS" ? "completed" : report.status === "CANCELED" ? "blocked" : "failed");
    const row = document.createElement("div");
    row.className = "history-row";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-label", "打开历史审计报告");
    const openReport = () => void openHistoryReport(report.id);
    row.addEventListener("click", openReport);
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openReport();
      }
    });

    const time = document.createElement("span");
    time.className = "history-time";
    time.textContent = formatTime(report.finishedAt || report.startedAt);

    const status = document.createElement("span");
    status.className = `status-badge ${meta.className}`;
    status.textContent = meta.label;

    const summary = document.createElement("span");
    summary.className = "history-summary";
    const total = document.createElement("strong");
    total.textContent = `${report.summary.models || report.summary.total} 个模型`;
    const detail = document.createElement("span");
    detail.textContent = `通过 ${report.summary.passed} · 失败 ${report.summary.failed} · 取消 ${report.summary.canceled}`;
    summary.append(total, detail);

    const agents = document.createElement("span");
    agents.className = "history-agents";
    const defaultAgent = report.defaultAgentName || report.defaultAgentKey || "cutej";
    agents.textContent = `${report.appName || "CuteJ"} ${report.appVersion || "unknown"} · 默认智能体 ${defaultAgent} · 扫描 ${report.agentsScanned} 个智能体`;

    const actions = document.createElement("span");
    actions.className = "history-actions";

    const open = document.createElement("button");
    open.type = "button";
    open.className = "history-open";
    open.textContent = "查看报告";
    open.addEventListener("click", (event) => {
      event.stopPropagation();
      openReport();
    });

    const del = document.createElement("button");
    del.type = "button";
    del.className = "history-delete";
    del.textContent = "删除";
    del.title = "删除这条历史审计记录";
    del.addEventListener("click", (event) => {
      event.stopPropagation();
      void deleteHistoryReport(report.id, del);
    });

    actions.append(open, del);
    row.append(time, status, summary, agents, actions);
    elements.historyList.append(row);
  }
}

async function loadHistory() {
  elements.refreshHistoryButton.disabled = true;
  try {
    const payload = await api("/api/history");
    renderHistory(payload.reports || []);
  } catch (error) {
    clearChildren(elements.historyList);
    const failure = document.createElement("div");
    failure.className = "history-empty";
    failure.textContent = `历史记录加载失败：${error.message}`;
    elements.historyList.append(failure);
  } finally {
    elements.refreshHistoryButton.disabled = false;
  }
}

async function deleteHistoryReport(id, button) {
  if (!window.confirm("确定删除这条历史审计记录吗？删除后不可恢复。")) return;
  if (button) button.disabled = true;
  try {
    await api(`/api/history/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadHistory();
  } catch (error) {
    elements.connectionHint.textContent = `删除历史记录失败：${error.message}`;
    if (button) button.disabled = false;
  }
}

async function openHistoryReport(id) {
  try {
    const payload = await api(`/api/history/${encodeURIComponent(id)}`);
    renderReport(payload.report);
    elements.reportBand.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    elements.connectionHint.textContent = `历史报告加载失败：${error.message}`;
  }
}

async function saveConnection() {
  elements.saveConfigButton.disabled = true;
  try {
    const payload = await api("/api/config", {
      method: "PUT",
      body: JSON.stringify(connectionPayload())
    });
    state.config = payload.config;
    elements.tokenState.textContent = tokenSourceLabel(payload.config);
    elements.tokenState.classList.toggle("available", payload.config.tokenAvailable);
    elements.tokenState.title = payload.config.tokenIssue || "";
    elements.connectionHint.textContent = payload.config.tokenAvailable
      ? "连接配置已保存；临时 Token 不会保存。"
      : (payload.config.tokenIssue
        ? `Token 仍不可用：${payload.config.tokenIssue}`
        : "连接配置已保存；临时 Token 不会保存。");
  } catch (error) {
    elements.connectionHint.textContent = error.message;
  } finally {
    elements.saveConfigButton.disabled = false;
  }
}

async function startAudit() {
  stopAllPolling();
  // 新一轮全量审计：卡片上的旧结果清零，重测结果也让位给新全量结果
  state.singleResults.clear();
  state.fullResults = [];
  patchCatalogCards();
  setBusy(true);
  setStatus("queued");
  const modelCount = state.catalog?.models?.length || 0;
  elements.phaseLabel.textContent = modelCount ? "开始全量模型审计" : "正在发现全部模型";
  elements.phaseMessage.textContent = modelCount
    ? `对 ${modelCount} 个模型按 5 档思考强度启动审计…`
    : "正在扫描全部智能体和模型目录…";
  elements.progressLabel.textContent = elements.phaseMessage.textContent;
  setProgress(0);
  try {
    const payload = await api("/api/runs", {
      method: "POST",
      body: JSON.stringify(connectionPayload())
    });
    renderJob(payload.job);
    initPolling(payload.job.id, "", payload.job.status);
  } catch (error) {
    syncBusyState();
    setStatus("failed");
    elements.phaseLabel.textContent = "无法启动审计";
    elements.phaseMessage.textContent = error.message;
    elements.progressLabel.textContent = error.message;
  }
}

async function stopAudit() {
  const ids = [...state.activeJobs.keys()];
  if (!ids.length) return;
  elements.stopButton.disabled = true;
  try {
    await Promise.all(ids.map((id) => api(`/api/runs/${id}/cancel`, { method: "POST" })));
    elements.phaseMessage.textContent = "正在停止模型调用并清理临时会话…";
  } catch (error) {
    elements.phaseMessage.textContent = error.message;
  } finally {
    elements.stopButton.disabled = false;
  }
}

function reportCsv(report) {
  const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const hasEffort = (report.results || []).some((result) => result.reasoningEffort);
  const rows = [
    [
      "App", "App 版本", "模型", "模型 Key", "供应商", "智能体", "智能体 Key",
      ...(hasEffort ? ["思考强度", "思考强度标签"] : []),
      "状态", "耗时(ms)", "错误码", "错误信息", "响应"
    ],
    ...(report.results || []).map((result) => [
      report.appName || "CuteJ",
      report.appVersion || "",
      result.modelName || result.name || result.key,
      result.modelKey || result.key,
      result.provider || "",
      result.agentName || result.agentKey,
      result.agentKey,
      ...(hasEffort ? [result.reasoningEffort || "", result.reasoningEffortLabel || ""] : []),
      statusMeta(result.status).label,
      result.latencyMs,
      result.error?.code || "",
      result.error?.message || "",
      result.response || ""
    ])
  ];
  return rows.map((row) => row.map(quote).join(",")).join("\r\n");
}

function reportText(report) {
  return [
    "模型链路审计",
    `App: ${report.appName || "CuteJ"} ${report.appVersion || "unknown"}`,
    `Platform: ${report.platformUrl}`,
    `默认智能体: ${report.defaultAgentName || report.defaultAgentKey || "cutej"} (${report.defaultAgentKey || "cutej"})`,
    `扫描智能体: ${report.agentsScanned}`,
    `汇总: 模型 ${report.summary.models || 0} · 测试项 ${report.summary.total} · 通过 ${report.summary.passed} / 失败 ${report.summary.failed} / 取消 ${report.summary.canceled}`,
    "",
    ...report.results.map((result) => {
      const effort = result.reasoningEffortLabel ? ` [${result.reasoningEffortLabel}]` : "";
      const model = result.modelName || result.name || result.modelKey || result.key;
      const modelKey = result.modelKey || result.key;
      return `- [${statusMeta(result.status).label}] ${model}${effort} (${modelKey}) · ${result.agentKey} · ${result.latencyMs}ms · ${resultDetail(result)}`;
    })
  ].join("\n");
}

async function copyReport() {
  if (!state.report) return;
  try {
    await navigator.clipboard.writeText(reportText(state.report));
    elements.connectionHint.textContent = "最终报告已复制。";
  } catch (error) {
    elements.connectionHint.textContent = `复制失败：${error.message}`;
  }
}

function exportReport() {
  if (!state.report) return;
  const blob = new Blob(["\uFEFF", reportCsv(state.report)], {
    type: "text/csv;charset=utf-8"
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const reportFolder = String(state.report.reportFiles?.json || "")
    .split(/[\\/]/u)
    .filter(Boolean)
    .at(-2);
  anchor.download = `model-chain-audit-${reportFolder || state.job?.id || "report"}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function renderCatalog(discovery) {
  const models = discovery?.models || [];
  clearChildren(elements.catalogList);
  state.catalogCards.clear();
  state.catalogChipEls.clear();
  state.catalogResultEls.clear();
  state.catalogMeta.clear();
  elements.catalogCount.textContent = `${models.length} 个模型`;
  if (!models.length) {
    const empty = document.createElement("div");
    empty.className = "empty-result";
    empty.append(icon("hub"));
    const copy = document.createElement("span");
    copy.textContent = "尚未发现模型。点击「发现全部模型」获取模型列表。";
    empty.append(copy);
    elements.catalogList.append(empty);
    return;
  }
  for (const model of models) {
    const modelKey = modelKeyOf(model);
    const card = document.createElement("article");
    card.className = "catalog-card";
    card.dataset.modelKey = modelKey;
    card.title = "点击查看该模型各档思考强度详情";
    card.addEventListener("click", () => openResultDialogForModel(model));

    const head = document.createElement("div");
    head.className = "catalog-card-head";
    const avatar = document.createElement("span");
    avatar.className = "catalog-avatar";
    avatar.textContent = initialsOf(model.name || model.key);
    const body = document.createElement("div");
    body.className = "catalog-model";
    const name = document.createElement("strong");
    name.textContent = model.name || model.key;
    const key = document.createElement("span");
    key.textContent = model.key;
    body.append(name, key);
    const provider = document.createElement("span");
    provider.className = "provider-chip";
    provider.textContent = model.provider || "Model";
    head.append(avatar, body, provider);

    const meta = document.createElement("div");
    meta.className = "catalog-card-meta";
    const agent = document.createElement("span");
    agent.className = "catalog-card-agent";
    agent.textContent = `智能体：${model.agentName || model.agentKey}（${model.agentKey}）`;
    const label = document.createElement("span");
    label.className = "catalog-card-label";
    label.textContent = "审计思考强度";
    const chips = document.createElement("div");
    chips.className = "effort-row";
    const chipEls = new Map();
    const supported = new Set(model.supportedEfforts || []);
    for (const effort of EFFORT_ORDER) {
      const chip = document.createElement("span");
      chip.className = "effort-chip plain idle";
      if (!supported.has(effort)) chip.classList.add("unsupported");
      chip.textContent = EFFORT_LABELS[effort] || effort;
      chip.title = supported.has(effort)
        ? `${EFFORT_LABELS[effort] || effort}思考强度 · 平台声明支持`
        : `${EFFORT_LABELS[effort] || effort}思考强度 · 平台未声明，审计仍会尝试`;
      chips.append(chip);
      chipEls.set(effort, chip);
    }
    meta.append(agent, label, chips);

    // 结果区：直接挂在原卡片上
    const result = document.createElement("div");
    result.className = "catalog-card-result";
    const statusBadge = document.createElement("span");
    statusBadge.className = "result-status idle";
    statusBadge.textContent = "等待开始";
    const preview = document.createElement("p");
    preview.className = "catalog-card-preview";
    preview.textContent = "尚未测试。点「开始审计」全量验证，或点「单独重测」仅重测该模型。";
    const actions = document.createElement("div");
    actions.className = "catalog-card-actions";
    const detailButton = document.createElement("button");
    detailButton.type = "button";
    detailButton.className = "card-action-button";
    detailButton.textContent = "查看详情";
    detailButton.title = "查看该模型各档思考强度的详细结果与报错";
    detailButton.addEventListener("click", (event) => {
      event.stopPropagation();
      openResultDialogForModel(model);
    });
    const retestButton = document.createElement("button");
    retestButton.type = "button";
    retestButton.className = "card-action-button retest-button";
    retestButton.textContent = "单独重测";
    retestButton.title = "仅对该模型按五档思考强度重新执行一遍审计";
    retestButton.addEventListener("click", (event) => {
      event.stopPropagation();
      void reattestModel(model);
    });
    actions.append(detailButton, retestButton);
    result.append(statusBadge, preview, actions);

    card.append(head, meta, result);
    elements.catalogList.append(card);

    state.catalogCards.set(modelKey, card);
    state.catalogChipEls.set(modelKey, chipEls);
    state.catalogResultEls.set(modelKey, { statusBadge, preview, retestButton });
    state.catalogMeta.set(modelKey, { model, supported });
  }
}

// 单独重测某个模型：对已发现的模型卡片手动再执行一遍五档思考强度审计。
async function reattestModel(model) {
  const modelKey = modelKeyOf(model);
  if (isSingleJobActive(modelKey)) return;
  try {
    const payload = await api("/api/runs/single", {
      method: "POST",
      body: JSON.stringify({ ...connectionPayload(), modelKey })
    });
    const job = payload.job;
    // 该模型立刻进入重测状态，chips 归零重来
    state.singleResults.delete(modelKey);
    patchCatalogCards(modelKey);
    initPolling(job.id, modelKey, job.status);
    renderSingleJob(job);
  } catch (error) {
    elements.connectionHint.textContent = `单独重测启动失败：${error.message}`;
    patchCatalogCards(modelKey);
  }
}

function buildDiagnosticsText(platformUrl, tokenSource, warnings, diagnostics) {
  const lines = ["CuteJ 模型审计 - 发现模型诊断信息", ""];
  if (platformUrl) lines.push(`平台地址: ${platformUrl}`);
  if (tokenSource) lines.push(`Token 来源: ${tokenSource}`);
  lines.push(`时间: ${formatTime(new Date().toISOString())}`, "");
  const pushSample = (title, item) => {
    lines.push(`### ${title}`);
    if (item && item.status != null) lines.push(`HTTP: ${item.status}`);
    if (item && item.shape) lines.push(`响应形态: ${item.shape}`);
    if (item && item.rawCount != null) lines.push(`条目数: ${item.rawCount}`);
    if (item && item.dropped) lines.push(`被过滤: ${item.dropped}`);
    if (item && item.error) lines.push(`错误: ${item.error}`);
    if (item && item.rawSample) lines.push(`原始响应片段: ${item.rawSample}`);
    lines.push("");
  };
  if (diagnostics?.agentList) pushSample("/api/agents", diagnostics.agentList);
  if (Array.isArray(diagnostics?.agents)) {
    diagnostics.agents.forEach((item, index) => {
      pushSample(`/api/model-options (agent: ${item.agentKey || index + 1})`, item);
    });
  }
  if (Array.isArray(warnings)) {
    for (const item of warnings) {
      if (item && (item.message || item.rawSample)) {
        pushSample(`警告 (${item.agentKey || item.agentName || "platform"})`, item);
      }
    }
  }
  return lines.join("\n");
}

function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  textarea.remove();
  return ok ? Promise.resolve() : Promise.reject(new Error("copy failed"));
}

function renderDiscoveryWarnings(warnings, diagnostics, context = {}) {
  const list = (Array.isArray(warnings) ? warnings : []).filter((item) => item && item.message);
  const warningEl = elements.discoveryWarnings;
  clearChildren(warningEl);
  if (!list.length) {
    warningEl.classList.add("hidden");
    return;
  }
  warningEl.classList.remove("hidden");
  for (const item of list) {
    const row = document.createElement("div");
    row.className = "discovery-warning-row";
    const tag = document.createElement("span");
    tag.className = "discovery-warning-key";
    tag.textContent = item.agentKey || item.agentName || "平台";
    const text = document.createElement("span");
    text.textContent = item.message;
    row.append(tag, text);
    warningEl.append(row);
    if (item.shape || item.status != null || item.rawSample) {
      const meta = document.createElement("div");
      meta.className = "discovery-warning-meta";
      const chips = [];
      if (item.status != null) chips.push(`HTTP ${item.status}`);
      if (item.shape) chips.push(`形态 ${item.shape}`);
      if (item.rawCount != null) chips.push(`${item.rawCount} 条`);
      if (chips.length) {
        const chipLine = document.createElement("div");
        chipLine.textContent = chips.join("  |  ");
        meta.append(chipLine);
      }
      if (item.rawSample) {
        const details = document.createElement("details");
        details.className = "discovery-raw";
        const summaryEl = document.createElement("summary");
        summaryEl.textContent = "查看原始响应片段";
        const pre = document.createElement("pre");
        pre.textContent = item.rawSample;
        details.append(summaryEl, pre);
        meta.append(details);
      }
      warningEl.append(meta);
    }
  }
  if (diagnostics) {
    const summary = document.createElement("div");
    summary.className = "discovery-warning-summary";
    const agentList = diagnostics.agentList;
    const parts = [];
    if (agentList) {
      parts.push(`/api/agents 响应形态：${agentList.shape}${agentList.status != null ? `（HTTP ${agentList.status}）` : ""}，共 ${agentList.rawCount} 条`);
      if (agentList.dropped) parts.push(`因缺少 key 被过滤 ${agentList.dropped} 条`);
    }
    if (Array.isArray(diagnostics.agents) && diagnostics.agents.length) {
      const shapes = [...new Set(diagnostics.agents.map((item) => item.shape || item.error || "?"))].join(" / ");
      parts.push(`/api/model-options 响应形态：${shapes}`);
    }
    summary.textContent = parts.join("；");
    warningEl.append(summary);
  }
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "btn discovery-copy";
  copy.textContent = "复制诊断信息";
  copy.addEventListener("click", async () => {
    try {
      const text = buildDiagnosticsText(
        context.platformUrl || "",
        context.tokenSource || "",
        warnings,
        diagnostics
      );
      await copyTextToClipboard(text);
      copy.textContent = "已复制 ✓";
      setTimeout(() => { copy.textContent = "复制诊断信息"; }, 1500);
    } catch {
      copy.textContent = "复制失败";
    }
  });
  warningEl.append(copy);
}

async function discoverModels() {
  elements.discoverButton.disabled = true;
  const label = elements.discoverButton.querySelector("span");
  label.textContent = "正在发现模型…";
  elements.catalogHint.textContent = "正在扫描全部智能体和模型目录…";
  try {
    const payload = await api("/api/discover", {
      method: "POST",
      body: JSON.stringify(connectionPayload())
    });
    elements.lastDiscovery = {
      platformUrl: payload.platformUrl || connectionPayload().platformUrl,
      tokenSource: payload.tokenSource || "",
      agentWarnings: payload.agentWarnings || [],
      diagnostics: payload.diagnostics || null
    };
    renderDiscoveryWarnings(payload.agentWarnings, payload.diagnostics, elements.lastDiscovery);
    if (!payload.discovery) {
      // 平台可达但没有发现任何模型：展示具体原因，不清空旧卡片状态。
      state.catalog = null;
      elements.catalogHint.textContent = `发现失败：${payload.error || "未发现模型"}`;
      elements.phaseMessage.textContent = `发现失败：${payload.error || "未发现模型"}`;
      elements.catalogCount.textContent = "0 个模型";
      clearChildren(elements.catalogList);
      const empty = document.createElement("div");
      empty.className = "empty-result";
      empty.append(icon("hub"));
      const copy = document.createElement("span");
      copy.textContent = (payload.agentWarnings && payload.agentWarnings.length)
        ? "未发现模型，请根据上方提示检查 Platform 配置。"
        : "未发现模型。请确认 Platform 地址正确、已登录且已注册智能体。";
      empty.append(copy);
      elements.catalogList.append(empty);
      syncBusyState();
      return;
    }
    // 重新发现即重置卡片上的旧结果
    state.fullResults = [];
    state.singleResults.clear();
    state.catalog = payload.discovery;
    renderCatalog(payload.discovery);
    patchCatalogCards();
    const modelCount = payload.discovery.models?.length || 0;
    const effortCount = payload.discovery.reasoningEfforts?.length || 5;
    const total = modelCount * effortCount;
    elements.catalogHint.textContent = `发现 ${payload.discovery.agentsScanned} 个智能体，共 ${modelCount} 个唯一模型。`;
    elements.discoverySummary.textContent = `已发现 ${modelCount} 个模型；开始审计后，每个模型将按 低 / 中 / 高 / 超高 / 最高 五档思考强度逐一验证，共 ${total} 项。结果直接显示在卡片上，点「单独重测」可重验单个模型。`;
    elements.phaseMessage.textContent = `已发现 ${modelCount} 个模型，卡片已展示，可点击「开始审计」。`;
    syncBusyState();
  } catch (error) {
    state.catalog = null;
    elements.catalogHint.textContent = `发现失败：${error.message}`;
    elements.phaseMessage.textContent = `发现失败：${error.message}`;
  } finally {
    label.textContent = "发现全部模型";
    elements.discoverButton.disabled = false;
  }
}

// 浏览器内置目录树：在页面里直接浏览目录并选择（系统对话框在 Windows 上易被前台锁压制，且是古董树形 UI）。
async function pickDataHome() {
  const initial = elements.dataHome.value.trim();
  elements.dirPickerDialog.showModal();
  await navigateDir(initial);
}

async function navigateDir(requestedPath) {
  if (state.dirPicker.busy) return;
  state.dirPicker.busy = true;
  elements.dirPickerError.textContent = "";
  elements.dirPickerList.textContent = "";
  const empty = document.createElement("div");
  empty.className = "dir-picker-empty";
  empty.textContent = "正在读取目录…";
  elements.dirPickerList.append(empty);
  try {
    // 空路径交给服务端决定：Windows 回到磁盘列表，其它系统回到主目录
    const data = await api(`/api/fs/list?path=${encodeURIComponent(requestedPath)}`);
    renderDirList(data);
  } catch (error) {
    elements.dirPickerError.textContent = error.message;
    elements.dirPickerList.textContent = "";
    const row = document.createElement("div");
    row.className = "dir-picker-empty";
    row.textContent = "目录读取失败：" + error.message;
    elements.dirPickerList.append(row);
  } finally {
    state.dirPicker.busy = false;
  }
}

function renderDirList(data) {
  state.dirPicker.path = data.cwd || "";
  state.dirPicker.parent = data.parent || "";
  const isDriveTier = !data.cwd;
  elements.dirPickerPath.textContent = isDriveTier ? "请选择磁盘" : data.cwd;
  elements.dirPickerUp.disabled = !data.parent && !isDriveTier;
  elements.dirPickerHomeLabel.textContent = isDriveTier ? "刷新" : "主目录";
  if (data.error && data.fellBack) {
    elements.dirPickerError.textContent = `目录不可访问，已跳转到上一级：${data.error}`;
  } else if (data.error) {
    elements.dirPickerError.textContent = data.error;
  }
  // 磁盘层或目录读取失败时不允许直接“选择此目录”
  elements.dirPickerConfirm.disabled = Boolean(isDriveTier || data.error);
  elements.dirPickerList.textContent = "";

  if (isDriveTier && data.roots.length) {
    for (const root of data.roots) {
      const row = document.createElement("li");
      row.className = "dir-picker-row drive";
      row.innerHTML = `<svg class="icon"><use href="#i-drive"></use></svg><span class="dir-picker-name"></span><span class="dir-picker-path">本地磁盘</span>`;
      row.querySelector(".dir-picker-name").textContent = root;
      row.addEventListener("click", () => void navigateDir(root));
      elements.dirPickerList.append(row);
    }
    return;
  }

  if (!data.entries.length) {
    const empty = document.createElement("li");
    empty.className = "dir-picker-empty";
    empty.textContent = "此目录下没有子文件夹。";
    elements.dirPickerList.append(empty);
    return;
  }

  for (const entry of data.entries) {
    const row = document.createElement("li");
    row.className = "dir-picker-row";
    row.innerHTML = `<svg class="icon"><use href="#i-folder"></use></svg><span class="dir-picker-name"></span>`;
    row.querySelector(".dir-picker-name").textContent = entry.name;
    row.title = entry.path;
    row.addEventListener("click", () => void navigateDir(entry.path));
    elements.dirPickerList.append(row);
  }
}

function confirmDirPicker() {
  const picked = state.dirPicker.path;
  if (!picked) return;
  elements.dataHome.value = picked;
  elements.connectionHint.textContent = "已选择目录，点击「保存连接配置」生效。";
  elements.dirPickerDialog.close();
}

// 弹窗底部的「改用系统对话框」兜底入口
async function pickDataHomeNative() {
  try {
    const result = await api("/api/pick-directory", {
      method: "POST",
      body: JSON.stringify({ startPath: elements.dataHome.value.trim() })
    });
    if (result.ok && result.path) {
      elements.dataHome.value = result.path;
      elements.connectionHint.textContent = "已选择目录，点击「保存连接配置」生效。";
    } else if (!result.canceled) {
      elements.connectionHint.textContent = result.error || "选择目录失败";
    }
  } catch (error) {
    elements.connectionHint.textContent = error.message;
  }
}

function bindEvents() {
  elements.saveConfigButton.addEventListener("click", () => void saveConnection());
  elements.pickDataHomeButton.addEventListener("click", () => void pickDataHome());
  elements.dirPickerUp.addEventListener("click", () => {
    if (elements.dirPickerPath.textContent === "请选择磁盘") {
      void navigateDir("");
    } else if (state.dirPicker.parent) {
      void navigateDir(state.dirPicker.parent);
    }
  });
  elements.dirPickerHome.addEventListener("click", () => void navigateDir(""));
  elements.dirPickerClose.addEventListener("click", () => elements.dirPickerDialog.close());
  elements.dirPickerCancel.addEventListener("click", () => elements.dirPickerDialog.close());
  elements.dirPickerConfirm.addEventListener("click", confirmDirPicker);
  elements.dirPickerUseNative.addEventListener("click", () => {
    elements.dirPickerDialog.close();
    void pickDataHomeNative();
  });
  elements.dirPickerDialog.addEventListener("click", (event) => {
    if (event.target === elements.dirPickerDialog) elements.dirPickerDialog.close();
  });
  elements.discoverButton.addEventListener("click", () => void discoverModels());
  elements.startButton.addEventListener("click", () => void startAudit());
  elements.stopButton.addEventListener("click", () => void stopAudit());
  elements.copyButton.addEventListener("click", () => void copyReport());
  elements.exportButton.addEventListener("click", exportReport);
  elements.refreshHistoryButton.addEventListener("click", () => void loadHistory());
  elements.closeResultDialog.addEventListener("click", () => elements.resultDialog.close());
  elements.resultDialog.addEventListener("click", (event) => {
    if (event.target === elements.resultDialog) elements.resultDialog.close();
  });
}

async function init() {
  bindEvents();
  await loadConfig();
  void loadHistory();
  try {
    const payload = await api("/api/runs");
    for (const job of payload.jobs || []) {
      if (["queued", "running"].includes(job.status)) {
        initPolling(job.id, job.options?.singleModelKey || "", job.status);
        renderJob(job);
      }
    }
  } catch {
    // No run history yet.
  }
}

void init();
