// 「发现全部模型」：诊断信息、告警展示与模型发现流程。
import { elements, icon, clearChildren, formatTime } from "./dom.mjs";
import { state } from "./store.mjs";
import { api, connectionPayload } from "./api.mjs";
import { syncBusyState } from "./status.mjs";
import { renderCatalog, patchCatalogCards } from "./catalog.mjs";

export function buildDiagnosticsText(platformUrl, tokenSource, warnings, diagnostics) {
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

export function copyTextToClipboard(text) {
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

export function renderDiscoveryWarnings(warnings, diagnostics, context = {}) {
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

export async function discoverModels() {
  elements.discoverButton.disabled = true;
  const label = elements.discoverButton.querySelector("span");
  label.textContent = "正在发现模型…";
  elements.catalogHint.textContent = "正在扫描全部智能体和模型目录…";
  try {
    const payload = await api("/api/discover", {
      method: "POST",
      body: JSON.stringify(connectionPayload())
    });
    state.lastDiscovery = {
      platformUrl: payload.platformUrl || connectionPayload().platformUrl,
      tokenSource: payload.tokenSource || "",
      agentWarnings: payload.agentWarnings || [],
      diagnostics: payload.diagnostics || null
    };
    renderDiscoveryWarnings(payload.agentWarnings, payload.diagnostics, state.lastDiscovery);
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