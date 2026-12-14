// 审计结果的纯逻辑：模型/档位归组、展示取值、任务活动判断与局部汇总。
import { statusMeta } from "./dom.mjs";
import { state } from "./store.mjs";

export function resultDetail(result) {
  return result.error
    ? `[${result.error.code}] ${result.error.message}`
    : result.response || "未返回内容";
}

export function groupOverallStatus(items) {
  if (items.some((item) => item.status === "failed")) return "failed";
  if (items.some((item) => item.status === "canceled")) return "canceled";
  return "passed";
}

export function groupResults(results) {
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

export function modelKeyOf(model) {
  return model.modelKey || model.key;
}

export function resultModelKey(result) {
  return result.modelKey || result.key;
}

export function effortKeyOf(result) {
  return String(result.reasoningEffort || "").toUpperCase();
}

// 卡片展示某一模型的结果：优先单模型重测，其次全量审计结果。
export function resultsForDisplay(modelKey) {
  if (state.singleResults.has(modelKey)) return state.singleResults.get(modelKey);
  return (state.fullResults || []).filter((result) => resultModelKey(result) === modelKey);
}

export function isFullJobActive() {
  return [...state.activeJobs.values()]
    .some((entry) => !entry.singleModelKey && ["queued", "running"].includes(entry.status));
}

export function isSingleJobActive(modelKey) {
  if (!modelKey) return false;
  return [...state.activeJobs.values()]
    .some((entry) => entry.singleModelKey === modelKey && ["queued", "running"].includes(entry.status));
}

export function effortStatus(item) {
  if (!item) return { key: "idle", label: "待测" };
  const meta = statusMeta(item.status);
  return { key: meta.className, label: meta.label };
}

export function summarizePartial(results) {
  const models = new Set((results || []).map((result) => result.modelKey || result.key));
  const summary = { models: models.size, total: results.length, passed: 0, failed: 0, canceled: 0 };
  for (const result of results || []) {
    if (result.status === "passed") summary.passed += 1;
    else if (result.status === "failed") summary.failed += 1;
    else if (result.status === "canceled") summary.canceled += 1;
  }
  return summary;
}