// 模型详情弹窗：单档结果行、可展开的错误/响应详情，以及按模型聚合的详情视图。
import { elements, icon, statusMeta, clearChildren, detailItem, errorBlock } from "./dom.mjs";
import { state } from "./store.mjs";
import { effortStatus, groupOverallStatus, resultsForDisplay, modelKeyOf, resultDetail } from "./results.mjs";

export function effortRow(item) {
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

export function effortDetailRow(item) {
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

export function openResultDialog(entry) {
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

export function openResultDialogForModel(model) {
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