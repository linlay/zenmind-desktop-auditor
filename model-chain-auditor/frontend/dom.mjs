// 所有 DOM 句柄与通用 DOM/格式化工具。模块脚本是 defer 执行，导入时 DOM 已经就绪。
export const elements = {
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

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

export function formatTime(value) {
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

export function statusMeta(status) {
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

export function clearChildren(element) {
  element.replaceChildren();
}

export function initialsOf(text) {
  const clean = String(text || "?")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const parts = clean.split(/\s+/u).filter(Boolean);
  if (parts.length > 1) {
    return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || "?";
}

export function detailItem(label, value) {
  const item = document.createElement("div");
  item.className = "result-detail-item";
  const key = document.createElement("span");
  key.textContent = label;
  const content = document.createElement("strong");
  content.textContent = value || "--";
  item.append(key, content);
  return item;
}

export function errorBlock(title, value) {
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