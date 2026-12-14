// 报告展示与导出：渲染最终报告、复制文本、导出 CSV。
import { elements, statusMeta } from "./dom.mjs";
import { state, EFFORT_ORDER, EFFORT_LABELS } from "./store.mjs";
import { groupResults, resultDetail } from "./results.mjs";
import { updateSummary, syncBusyState } from "./status.mjs";
import { renderCatalog, patchCatalogCards } from "./catalog.mjs";

export function renderReport(report) {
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

export function reportCsv(report) {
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

export function reportText(report) {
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

export async function copyReport() {
  if (!state.report) return;
  try {
    await navigator.clipboard.writeText(reportText(state.report));
    elements.connectionHint.textContent = "最终报告已复制。";
  } catch (error) {
    elements.connectionHint.textContent = `复制失败：${error.message}`;
  }
}

export function exportReport() {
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