// 顶部状态条、进度条、按钮忙碌态、汇总数字与执行记录。
import { elements, statusMeta, formatTime, clearChildren } from "./dom.mjs";
import { state } from "./store.mjs";

export function setStatus(status) {
  const meta = statusMeta(status);
  elements.statusBadge.textContent = meta.label;
  elements.statusBadge.className = `status-badge ${meta.className}`;
}

export function setProgress(percent, label = "") {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  elements.progressPercent.textContent = `${value}%`;
  elements.progressBar.style.width = `${value}%`;
  elements.progressTrack.setAttribute("aria-valuenow", String(value));
  if (label) elements.progressLabel.textContent = label;
}

export function setBusy(busy, label = "全量审计中") {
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
export function syncBusyState() {
  const entries = [...state.activeJobs.values()];
  const running = (entry) => ["queued", "running"].includes(entry.status);
  const anyFull = entries.some((entry) => !entry.singleModelKey && running(entry));
  const anySingle = entries.some((entry) => entry.singleModelKey && running(entry));
  if (anyFull) return setBusy(true, "全量审计中");
  if (anySingle) return setBusy(true, "重测中…");
  return setBusy(false);
}

export function renderActivity(events = []) {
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

export function updateSummary(summary = {}) {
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