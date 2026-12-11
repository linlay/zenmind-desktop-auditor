// 模型卡片：发现结果渲染、结果就地刷新、单模型重测入口。
import { elements, icon, clearChildren, initialsOf, statusMeta } from "./dom.mjs";
import { state, EFFORT_ORDER, EFFORT_LABELS } from "./store.mjs";
import {
  resultsForDisplay,
  isFullJobActive,
  isSingleJobActive,
  effortKeyOf,
  groupOverallStatus,
  modelKeyOf
} from "./results.mjs";
import { openResultDialogForModel } from "./dialog.mjs";
import { initPolling, renderSingleJob } from "./jobs.mjs";
import { api, connectionPayload } from "./api.mjs";

export function modelPreviewText(items, totalEfforts, singleActive, overall) {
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
export function patchCatalogCards(onlyModelKey) {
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

export function renderCatalog(discovery) {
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
export async function reattestModel(model) {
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