// 审计任务的启动、轮询与渲染（全量审计与单模型重测共用同一套轮询）。
import { elements } from "./dom.mjs";
import { state } from "./store.mjs";
import { api, connectionPayload } from "./api.mjs";
import {
  setStatus,
  setProgress,
  setBusy,
  syncBusyState,
  renderActivity,
  updateSummary
} from "./status.mjs";
import { isFullJobActive, summarizePartial } from "./results.mjs";
import { renderReport } from "./report.mjs";
import { patchCatalogCards } from "./catalog.mjs";
import { loadHistory } from "./history.mjs";

export function initPolling(jobId, singleModelKey, status = "running") {
  if (state.activeJobs.has(jobId)) return;
  state.activeJobs.set(jobId, { timer: null, singleModelKey: singleModelKey || "", status });
  void pollJob(jobId);
}

export function stopPolling(jobId) {
  const entry = state.activeJobs.get(jobId);
  if (!entry) return;
  if (entry.timer) clearTimeout(entry.timer);
  state.activeJobs.delete(jobId);
}

export function stopAllPolling() {
  for (const jobId of [...state.activeJobs.keys()]) stopPolling(jobId);
}

export async function pollJob(jobId) {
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

export function renderJob(job) {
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

export function renderFullJob(job) {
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

export function renderSingleJob(job) {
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

export async function startAudit() {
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

export async function stopAudit() {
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