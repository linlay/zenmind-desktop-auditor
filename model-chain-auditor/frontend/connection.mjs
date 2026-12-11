// 连接配置：读取、回填、保存与 Token 状态文案。
import { elements } from "./dom.mjs";
import { state } from "./store.mjs";
import { api, connectionPayload } from "./api.mjs";

export function tokenSourceLabel(config) {
  if (!config?.tokenAvailable) return "Token 不可用";
  if (config.tokenSource === "desktop-local") {
    return config.dataHome ? "CuteJ 数据目录身份可用" : "本机 Desktop 身份可用";
  }
  if (config.tokenSource === "file") return "Token 文件可用";
  if (config.tokenSource === "environment") return "环境变量 Token 可用";
  if (config.tokenSource === "input") return "临时 Token 可用";
  return `Token 可用 · ${config.tokenSource || "unknown"}`;
}

// 按运行平台回填数据目录默认值（页面布局各平台保持一致）。
// macOS 数据目录固定 ~/.cutej：未自定义时回填默认值供查看，仍可手动修改。
export function applyPlatform(platform) {
  if (platform === "darwin" && !elements.dataHome.value.trim()) {
    elements.dataHome.value = "~/.cutej";
  }
}

export async function loadConfig() {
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

export async function saveConnection() {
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