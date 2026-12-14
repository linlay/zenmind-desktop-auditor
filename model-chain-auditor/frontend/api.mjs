// 与本地后端交互：统一 JSON 请求与连接配置读取。
import { elements } from "./dom.mjs";

export async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    ...options
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();
  if (!response.ok) {
    throw new Error(payload?.error || payload || `HTTP ${response.status}`);
  }
  return payload;
}

export function connectionPayload() {
  return {
    platformUrl: elements.platformUrl.value.trim(),
    agentKey: elements.agentKey.value.trim(),
    dataHome: elements.dataHome.value.trim(),
    tokenFile: elements.tokenFile.value.trim(),
    token: elements.temporaryToken.value.trim(),
    timeoutMs: Number(elements.timeoutMs.value),
    maxConcurrency: Number(elements.maxConcurrency.value) || 30,
    auditChatsVisible: elements.auditChatsVisible.checked,
    keepProbeChats: elements.auditChatsVisible.checked
  };
}