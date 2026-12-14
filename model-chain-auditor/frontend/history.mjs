// 历史审计记录：列出、重新打开、删除。
import { elements, clearChildren, formatTime, statusMeta } from "./dom.mjs";
import { api } from "./api.mjs";
import { renderReport } from "./report.mjs";

export function renderHistory(reports = []) {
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

export async function loadHistory() {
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

export async function deleteHistoryReport(id, button) {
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

export async function openHistoryReport(id) {
  try {
    const payload = await api(`/api/history/${encodeURIComponent(id)}`);
    renderReport(payload.report);
    elements.reportBand.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    elements.connectionHint.textContent = `历史报告加载失败：${error.message}`;
  }
}