import { createPrivateKey, createSign, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const AUDIT_MESSAGE = "你好";
export const DEFAULT_PLATFORM_URL = "http://127.0.0.1:17078";
export const DEFAULT_TIMEOUT_MS = 120_000;
// 小君：默认审计智能体。
export const DEFAULT_AGENT_KEY = "cutej";
// 并发上限：一次最多同时探测多少个“模型 × 思考强度”组合，避免把 Platform 打满导致大面积失败。
export const DEFAULT_MAX_CONCURRENCY = 30;

// 思考强度档位：低 / 中 / 高 / 超高 / 最高。审计要求每个模型逐档验证。
export const REASONING_EFFORTS = Object.freeze([
  { key: "LOW", label: "低" },
  { key: "MEDIUM", label: "中" },
  { key: "HIGH", label: "高" },
  { key: "XHIGH", label: "超高" },
  { key: "MAX", label: "最高" }
]);
export const ACTIVE_REASONING_EFFORT_KEYS = REASONING_EFFORTS.map((effort) => effort.key);
export const REASONING_EFFORT_LABELS = Object.freeze(
  Object.fromEntries(REASONING_EFFORTS.map((effort) => [effort.key, effort.label]))
);

export class PlatformRequestError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "PlatformRequestError";
    this.status = options.status ?? null;
    this.code = options.code ?? "platform_request_failed";
    this.data = options.data ?? null;
  }
}

function expandHome(value, homeDir) {
  const text = String(value ?? "").trim();
  if (text === "~") return homeDir;
  if (text.startsWith("~/")) return path.join(homeDir, text.slice(2));
  return text;
}

export function normalizePlatformUrl(value) {
  const text = String(value || DEFAULT_PLATFORM_URL).trim();
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error("Platform URL must be a valid http:// or https:// URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Platform URL must use http:// or https://.");
  }
  if (url.username || url.password) {
    throw new Error("Platform URL must not contain credentials.");
  }
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/+$/u, "");
}

export function defaultConfig(homeDir = os.homedir()) {
  return {
    schemaVersion: 1,
    platformUrl: DEFAULT_PLATFORM_URL,
    tokenFile: "",
    timeoutMs: DEFAULT_TIMEOUT_MS,
    agentKey: DEFAULT_AGENT_KEY,
    dataHome: "",
    auditChatsVisible: true,
    maxConcurrency: DEFAULT_MAX_CONCURRENCY,
    keepProbeChats: true
  };
}

export function normalizeConfig(input, homeDir = os.homedir(), fallback = defaultConfig(homeDir)) {
  const timeoutMs = input?.timeoutMs == null ? fallback.timeoutMs : Number(input.timeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 5_000 || timeoutMs > 30 * 60_000) {
    throw new Error("Model timeout must be an integer from 5000 to 1800000.");
  }
  const tokenFile = expandHome(input?.tokenFile ?? fallback.tokenFile, homeDir);
  const agentKey = String(input?.agentKey ?? fallback.agentKey ?? DEFAULT_AGENT_KEY).trim();
  const dataHome = expandHome(input?.dataHome ?? fallback.dataHome ?? "", homeDir);
  const auditChatsVisible = input?.auditChatsVisible == null
    ? fallback.auditChatsVisible !== false
    : Boolean(input.auditChatsVisible);
  const maxConcurrency = input?.maxConcurrency == null
    ? fallback.maxConcurrency || DEFAULT_MAX_CONCURRENCY
    : Number(input.maxConcurrency);
  if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 50) {
    throw new Error("Max concurrency must be an integer from 1 to 50.");
  }
  const keepProbeChats = input?.keepProbeChats == null
    ? fallback.keepProbeChats !== false
    : Boolean(input.keepProbeChats);
  return {
    schemaVersion: 1,
    platformUrl: normalizePlatformUrl(input?.platformUrl ?? fallback.platformUrl),
    tokenFile: tokenFile ? path.resolve(tokenFile) : "",
    timeoutMs,
    agentKey: agentKey || DEFAULT_AGENT_KEY,
    dataHome: dataHome ? path.resolve(dataHome) : "",
    auditChatsVisible,
    maxConcurrency,
    keepProbeChats
  };
}

export function loadConfig(configPath, homeDir = os.homedir()) {
  const fallback = defaultConfig(homeDir);
  try {
    return normalizeConfig(
      JSON.parse(fs.readFileSync(configPath, "utf8")),
      homeDir,
      fallback
    );
  } catch {
    return fallback;
  }
}

export function saveConfig(configPath, input, homeDir = os.homedir()) {
  const config = normalizeConfig(input, homeDir);
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const temporaryPath = `${configPath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  fs.renameSync(temporaryPath, configPath);
  return config;
}

export function resolveToken({
  token = "",
  tokenFile = "",
  homeDir = os.homedir(),
  dataHome = "",
  env = process.env,
  now = Date.now()
} = {}) {
  const explicit = String(token || "").trim().replace(/^Bearer\s+/iu, "");
  if (explicit) return { token: explicit, source: "input", tokenFile: "", tokenIssue: "" };
  const environmentToken = String(env.MODEL_AUDITOR_PLATFORM_TOKEN || "")
    .trim()
    .replace(/^Bearer\s+/iu, "");
  if (environmentToken) {
    return { token: environmentToken, source: "environment", tokenFile: "", tokenIssue: "" };
  }
  const local = createDesktopLocalToken(homeDir, now, dataHome);
  if (local.token) {
    return {
      token: local.token,
      source: "desktop-local",
      tokenFile: "",
      tokenIssue: ""
    };
  }
  const tokenFileValue = expandHome(tokenFile, homeDir);
  if (!tokenFileValue) {
    return { token: "", source: "", tokenFile: "", tokenIssue: local.reason || "" };
  }
  const absoluteTokenFile = path.resolve(tokenFileValue);
  try {
    const fileToken = fs.readFileSync(absoluteTokenFile, "utf8")
      .trim()
      .replace(/^Bearer\s+/iu, "");
    return {
      token: fileToken,
      source: fileToken ? "file" : "",
      tokenFile: absoluteTokenFile,
      tokenIssue: local.reason || ""
    };
  } catch {
    return {
      token: "",
      source: "",
      tokenFile: absoluteTokenFile,
      tokenIssue: local.reason || `Token 文件不可读：${absoluteTokenFile}`
    };
  }
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function base64urlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function createDesktopLocalToken(homeDir = os.homedir(), now = Date.now(), dataHome = "") {
  // Windows 版 CuteJ 的数据目录由用户自选，通过 dataHome 指定；macOS 固定使用 ~/.cutej。
  const cutejRoot = dataHome ? path.resolve(dataHome) : path.join(homeDir, ".cutej");
  const identityPath = path.join(cutejRoot, ".desktop", "secrets", "local-jwt", "identity.json");
  const profilePath = path.join(
    cutejRoot,
    ".desktop",
    "config",
    "services",
    "agent-platform",
    "configs",
    "desktop-jwt-profile.json"
  );
  const identity = readJsonFile(identityPath);
  const profile = readJsonFile(profilePath);
  if (!identity || !profile) {
    const missing = [];
    if (!identity) missing.push(`identity.json（${identityPath}）`);
    if (!profile) missing.push(`desktop-jwt-profile.json（${profilePath}）`);
    return {
      token: "",
      reason: `Desktop 本地身份不可用：缺少 ${missing.join("；")}。Windows 请在「CuteJ 数据目录」填写包含 .desktop 的数据目录，或改用临时 Token / Token 文件。`
    };
  }
  const missingFields = [];
  if (!identity.privateKey) missingFields.push("identity.privateKey");
  for (const field of ["kid", "issuer", "subject", "audience", "deviceId"]) {
    if (!profile[field]) missingFields.push(`profile.${field}`);
  }
  if (missingFields.length) {
    return {
      token: "",
      reason: `Desktop 本地身份不完整：${missingFields.join(", ")} 缺失（文件 ${profilePath}）。可能是 CuteJ 升级后字段变动，请重新登录 CuteJ 或改用临时 Token。`
    };
  }
  try {
    const iat = Math.floor(now / 1000);
    const header = { alg: "RS256", typ: "JWT", kid: profile.kid };
    const payload = {
      iss: profile.issuer,
      sub: profile.subject,
      aud: profile.audience,
      device_id: profile.deviceId,
      scope: "app",
      iat,
      exp: iat + 3600
    };
    const unsigned = `${base64urlJson(header)}.${base64urlJson(payload)}`;
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    const signature = signer.sign(createPrivateKey(identity.privateKey), "base64url");
    return {
      token: `${unsigned}.${signature}`,
      reason: "",
      identityPath,
      profilePath
    };
  } catch (error) {
    return {
      token: "",
      reason: error instanceof Error ? error.message : String(error)
    };
  }
}

function createId(prefix) {
  return `${prefix}_${randomUUID()}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseApiError(payload, status) {
  const structured = payload?.data?.error && typeof payload.data.error === "object"
    ? payload.data.error
    : null;
  return {
    code: String(structured?.code || payload?.code || status || "platform_request_failed"),
    message: String(structured?.message || payload?.msg || payload?.error || `HTTP ${status}`),
    status: Number(structured?.status || status || 0) || null,
    data: structured || payload?.data || null
  };
}

export async function platformRequest({
  platformUrl,
  pathName,
  method = "GET",
  body,
  token,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
  fetchImpl = fetch,
  capture
}) {
  const baseUrl = normalizePlatformUrl(platformUrl);
  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;
  const abortFromCaller = () => {
    externallyAborted = true;
    controller.abort();
  };
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetchImpl(`${baseUrl}${pathName}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
    const raw = await response.text();
    if (capture) {
      capture.status = response.status;
      capture.url = `${baseUrl}${pathName}`;
      capture.raw = raw;
    }
    let payload;
    try {
      payload = raw ? JSON.parse(raw) : {};
    } catch {
      throw new PlatformRequestError(
        raw.trim() || `Platform returned HTTP ${response.status}.`,
        { status: response.status, code: "platform_invalid_response", data: raw }
      );
    }
    if (!response.ok || Number(payload?.code) !== 0) {
      const parsed = parseApiError(payload, response.status);
      throw new PlatformRequestError(parsed.message, parsed);
    }
    return payload?.data;
  } catch (error) {
    if (error instanceof PlatformRequestError) throw error;
    if (timedOut) {
      throw new PlatformRequestError("Platform request timed out.", {
        code: "platform_timeout"
      });
    }
    if (externallyAborted || error?.name === "AbortError") {
      const aborted = new Error("Model audit canceled.");
      aborted.name = "AbortError";
      throw aborted;
    }
    throw new PlatformRequestError(error instanceof Error ? error.message : String(error), {
      code: "platform_network_error"
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

function createConnection(input, homeDir) {
  const resolved = resolveToken({
    token: input?.token,
    tokenFile: input?.tokenFile,
    homeDir,
    dataHome: input?.dataHome
  });
  return {
    platformUrl: normalizePlatformUrl(input?.platformUrl),
    token: resolved.token,
    tokenSource: resolved.source,
    tokenFile: resolved.tokenFile,
    timeoutMs: Number(input?.timeoutMs || DEFAULT_TIMEOUT_MS),
    fetchImpl: input?.fetchImpl || fetch
  };
}

// 兼容不同平台返回的容器结构：既可能是裸数组，也可能是 { data: [...] }、
// { agents: [...] } / { list: [...] } / { items: [...] } 等包装形式。
function pickArray(value, keys) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    for (const key of keys) {
      if (Array.isArray(value[key])) return value[key];
    }
  }
  return null;
}

function shapeOf(value) {
  if (Array.isArray(value)) return `array(${value.length})`;
  if (value && typeof value === "object") return `object[${Object.keys(value).join(",")}]`;
  return String(value === null ? "null" : typeof value);
}

// 截取原始响应片段用于诊断：压缩空白并限制长度，方便在界面上直接看出平台返回的真实结构。
function rawSample(value, max = 500) {
  if (value == null || value === "") return "";
  const text = String(value).replace(/\s+/gu, " ").trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export async function listAgents(input = {}) {
  const connection = createConnection(input, input.homeDir || os.homedir());
  const capture = {};
  try {
    const data = await platformRequest({
      ...connection,
      pathName: "/api/agents",
      capture
    });
    const raw = pickArray(data, ["agents", "agentList", "list", "items", "records", "rows", "data"]);
    const agents = (raw || [])
      .filter((agent) => agent && typeof agent === "object" && String(agent.key || agent.agentKey || agent.agentId || agent.id || "").trim())
      .map((agent) => {
        const key = String(agent.key || agent.agentKey || agent.agentId || agent.id).trim();
        return {
          key,
          name: String(agent.name || agent.displayName || agent.title || key).trim(),
          mode: String(agent.mode || ""),
          type: String(agent.type || "agent")
        };
      });
    return {
      agents,
      tokenSource: connection.tokenSource,
      diagnostics: {
        status: capture.status ?? null,
        shape: shapeOf(data),
        rawCount: raw ? raw.length : 0,
        dropped: raw ? raw.length - agents.length : 0,
        rawSample: rawSample(capture.raw)
      }
    };
  } catch (error) {
    if (error instanceof PlatformRequestError) {
      error.diagnostics = {
        status: capture.status ?? null,
        shape: shapeOf(error.data),
        rawSample: rawSample(capture.raw || (typeof error.data === "string" ? error.data : null))
      };
    }
    throw error;
  }
}

export async function listModels(input = {}) {
  const connection = createConnection(input, input.homeDir || os.homedir());
  const agentKey = String(input.agentKey || "").trim();
  if (!agentKey) throw new Error("Agent key is required.");
  const query = new URLSearchParams({ agentKey });
  const capture = {};
  try {
    const data = await platformRequest({
      ...connection,
      pathName: `/api/model-options?${query}`,
      capture
    });
    const container = data?.models ?? data;
    const raw = pickArray(container, ["models", "modelList", "modelOptions", "options", "list", "items", "records", "rows", "data"]);
    return {
      models: (raw || [])
        .filter((model) => String(model.key || model.modelId || model.id || "").trim())
        .map((model) => {
          const key = String(model.key || model.modelId || model.id).trim();
          return {
            key,
            name: String(model.name || model.displayName || model.title || key).trim(),
            provider: String(model.provider || "").trim(),
            icon: String(model.icon || "").trim(),
            modelId: String(model.modelId || model.id || key).trim(),
            protocol: String(model.protocol || "").trim(),
            reasoningEfforts: Array.isArray(model.reasoningEfforts)
              ? model.reasoningEfforts
                  .map((value) => String(value).trim().toUpperCase())
                  .filter((value) => ACTIVE_REASONING_EFFORT_KEYS.includes(value))
              : []
          };
        }),
      diagnostics: {
        status: capture.status ?? null,
        shape: shapeOf(data),
        rawCount: raw ? raw.length : 0,
        rawSample: rawSample(capture.raw)
      }
    };
  } catch (error) {
    if (error instanceof PlatformRequestError) {
      error.diagnostics = {
        status: capture.status ?? null,
        shape: shapeOf(error.data),
        rawSample: rawSample(capture.raw || (typeof error.data === "string" ? error.data : null))
      };
    }
    throw error;
  }
}

export async function discoverAllTargets(input = {}) {
  let result;
  try {
    result = await listAgents(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const diagnostics = error?.diagnostics || null;
    const warning = {
      agentKey: "",
      agentName: "",
      message: `/api/agents 请求失败：${message}`,
      status: diagnostics?.status ?? null,
      shape: diagnostics?.shape ?? null,
      rawSample: diagnostics?.rawSample || ""
    };
    const wrapped = new Error(`未发现可用模型。明细：${message}`);
    wrapped.warnings = [warning];
    wrapped.diagnostics = { agentList: diagnostics, agents: [] };
    throw wrapped;
  }
  const preferredAgentKey = String(input.preferredAgentKey || input.agentKey || DEFAULT_AGENT_KEY).trim();
  const agents = [...result.agents].sort((left, right) => {
    if (left.key === preferredAgentKey) return -1;
    if (right.key === preferredAgentKey) return 1;
    const leftBot = String(left.mode).toUpperCase() === "BOT" ? 1 : 0;
    const rightBot = String(right.mode).toUpperCase() === "BOT" ? 1 : 0;
    return leftBot - rightBot || left.name.localeCompare(right.name);
  });
  const catalogs = new Map();
  const agentWarnings = [];
  const agentDiagnostics = [];
  if (agents.length === 0) {
    agentWarnings.push({
      agentKey: "",
      agentName: "",
      message: `智能体列表为空（/api/agents 响应形态：${result.diagnostics.shape}${result.diagnostics.status ? `，HTTP ${result.diagnostics.status}` : ""}），请确认 Platform 地址正确、已登录且已注册智能体。`,
      status: result.diagnostics.status ?? null,
      shape: result.diagnostics.shape ?? null,
      rawSample: result.diagnostics.rawSample || ""
    });
  }
  for (const agent of agents) {
    try {
      const models = await listModels({
        ...input,
        agentKey: agent.key
      });
      catalogs.set(agent.key, models.models);
      if (models.models.length === 0) {
        agentWarnings.push({
          agentKey: agent.key,
          agentName: agent.name,
          message: `智能体「${agent.name}」未返回任何模型（/api/model-options 响应形态：${models.diagnostics.shape}${models.diagnostics.status ? `，HTTP ${models.diagnostics.status}` : ""}）。`,
          status: models.diagnostics.status ?? null,
          shape: models.diagnostics.shape ?? null,
          rawSample: models.diagnostics.rawSample || ""
        });
      }
      agentDiagnostics.push({
        agentKey: agent.key,
        shape: models.diagnostics.shape,
        status: models.diagnostics.status ?? null,
        count: models.models.length,
        rawSample: models.diagnostics.rawSample || ""
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      agentWarnings.push({
        agentKey: agent.key,
        agentName: agent.name,
        message,
        status: error?.diagnostics?.status ?? null,
        shape: error?.diagnostics?.shape ?? null,
        rawSample: error?.diagnostics?.rawSample || ""
      });
      agentDiagnostics.push({
        agentKey: agent.key,
        shape: error?.diagnostics?.shape ?? null,
        status: error?.diagnostics?.status ?? null,
        error: message,
        rawSample: error?.diagnostics?.rawSample || ""
      });
    }
  }
  const preferredAgent = agents.find((agent) => agent.key === preferredAgentKey) || null;
  const preferredModels = new Set(
    (catalogs.get(preferredAgentKey) || []).map((model) => model.key)
  );
  const seen = new Set();
  const targets = [];
  for (const agent of agents) {
    for (const model of catalogs.get(agent.key) || []) {
      if (seen.has(model.key)) continue;
      seen.add(model.key);
      const owner = preferredModels.has(model.key) && preferredAgent ? preferredAgent : agent;
      const supportedEfforts = Array.isArray(model.reasoningEfforts)
        ? model.reasoningEfforts
            .map((value) => String(value).trim().toUpperCase())
            .filter((value) => ACTIVE_REASONING_EFFORT_KEYS.includes(value))
        : [];
      targets.push({
        agentKey: owner.key,
        agentName: owner.name,
        model,
        supportedEfforts
      });
    }
  }
  if (targets.length === 0) {
    const details = agentWarnings.map((item) => `${item.agentKey || "platform"}: ${item.message}`).join("; ");
    const error = new Error(`未发现可用模型。${details ? ` 明细：${details}` : ""}`);
    error.warnings = agentWarnings;
    error.diagnostics = {
      agentList: result.diagnostics,
      agents: agentDiagnostics
    };
    throw error;
  }
  if (!preferredAgent) {
    agentWarnings.push({
      agentKey: preferredAgentKey,
      agentName: preferredAgentKey,
      message: "Default agent is not registered on this Platform; models keep their original agent."
    });
  }
  return {
    targets,
    agentsScanned: agents.length,
    agentWarnings,
    diagnostics: {
      agentList: result.diagnostics,
      agents: agentDiagnostics
    },
    preferredAgentKey,
    preferredAgentName: preferredAgent?.name || "",
    tokenSource: result.tokenSource,
    reasoningEfforts: REASONING_EFFORTS
  };
}

async function deleteProbeChat(connection, chatId) {
  if (!chatId) return { ok: true, error: "" };
  const query = new URLSearchParams({ chatId });
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await platformRequest({
        platformUrl: connection.platformUrl,
        pathName: `/api/chat/delete?${query}`,
        method: "POST",
        body: {},
        token: connection.token,
        timeoutMs: Math.min(5_000, connection.timeoutMs),
        fetchImpl: connection.fetchImpl
      });
      return { ok: true, error: "" };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt === 0) await sleep(250);
    }
  }
  return { ok: false, error: lastError };
}

export async function probeModel({
  connection,
  target,
  message = AUDIT_MESSAGE,
  signal,
  reasoningEffort = "",
  hidden = false,
  keepProbeChats = true
}) {
  const startedAt = Date.now();
  const chatId = createId("modelaudit-chat");
  const effortKey = ACTIVE_REASONING_EFFORT_KEYS.includes(
    String(reasoningEffort || "").trim().toUpperCase()
  )
    ? String(reasoningEffort).trim().toUpperCase()
    : "";
  let response = "";
  let error = null;
  let canceled = false;
  try {
    const data = await platformRequest({
      platformUrl: connection.platformUrl,
      pathName: "/api/query",
      method: "POST",
      body: {
        requestId: createId("modelaudit-run"),
        chatId,
        agentKey: target.agentKey,
        message: String(message || AUDIT_MESSAGE),
        stream: false,
        hidden: Boolean(hidden),
        planningMode: false,
        editingMode: false,
        accessLevel: "ask_for_approval",
        includeUsage: true,
        model: {
          key: target.model.key,
          ...(effortKey ? { reasoningEffort: effortKey } : {})
        }
      },
      token: connection.token,
      timeoutMs: connection.timeoutMs,
      signal,
      fetchImpl: connection.fetchImpl
    });
    response = String(data?.content || "").trim();
    if (!response) {
      error = {
        code: "empty_response",
        message: "Model returned no text.",
        status: null,
        data: null
      };
    }
  } catch (caught) {
    if (caught?.name === "AbortError") {
      canceled = true;
    } else if (caught instanceof PlatformRequestError) {
      error = {
        code: caught.code,
        message: caught.message,
        status: caught.status,
        data: caught.data
      };
    } else {
      error = {
        code: "model_audit_error",
        message: caught instanceof Error ? caught.message : String(caught),
        status: null,
        data: null
      };
    }
  }
  const cleanup = keepProbeChats
    ? { ok: true, error: "", skipped: true }
    : await deleteProbeChat(connection, chatId);
  const finishedAt = Date.now();
  return {
    key: target.model.key,
    name: target.model.name || target.model.key,
    modelKey: String(target.model.key),
    modelName: String(target.model.name || target.model.key),
    provider: target.model.provider || "",
    agentKey: target.agentKey,
    agentName: target.agentName,
    reasoningEffort: effortKey,
    reasoningEffortLabel: REASONING_EFFORT_LABELS[effortKey] || effortKey,
    status: canceled ? "canceled" : error ? "failed" : "passed",
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date(finishedAt).toISOString(),
    latencyMs: finishedAt - startedAt,
    response,
    error,
    chatId,
    cleanup
  };
}

export function summarize(results = []) {
  const summary = { total: 0, passed: 0, failed: 0, canceled: 0 };
  for (const result of results) {
    summary.total += 1;
    summary[result.status] = (summary[result.status] || 0) + 1;
  }
  return summary;
}

function timestampSlug(value) {
  return String(value).replace(/[:.]/gu, "-");
}

export function renderMarkdown(report) {
  const lines = [
    "# Model Chain Audit",
    "",
    `- Status: **${report.status}**`,
    `- App: ${report.appName || "CuteJ"} ${report.appVersion || "unknown"}`,
    `- Platform: \`${report.platformUrl}\``,
    `- Default agent: ${report.defaultAgentName || report.defaultAgentKey || "cutej"} (${report.defaultAgentKey || "cutej"})`,
    `- Agents scanned: ${report.agentsScanned}`,
    `- Message: \`${report.message}\``,
    `- Started: ${report.startedAt}`,
    `- Finished: ${report.finishedAt}`,
    `- Summary: ${report.summary.models || 0} models × ${report.reasoningEfforts?.length || 0} efforts = ${report.summary.total} tests, ${report.summary.passed} passed / ${report.summary.failed} failed / ${report.summary.canceled} canceled`,
    "",
    "| Model | Effort | Agent | Status | Latency | Result |",
    "| --- | --- | --- | --- | ---: | --- |",
    ...report.results.map((result) => {
      const detail = result.error
        ? `[${result.error.code}] ${result.error.message}`
        : result.response;
      const effort = result.reasoningEffortLabel
        ? `${result.reasoningEffortLabel} (${result.reasoningEffort})`
        : "";
      return `| ${String(result.modelName || result.name).replace(/\|/gu, "\\|")} | ${String(effort).replace(/\|/gu, "\\|")} | ${String(result.agentKey).replace(/\|/gu, "\\|")} | ${result.status} | ${result.latencyMs} ms | ${String(detail || "").replace(/\|/gu, "\\|").replace(/\n/gu, " ")} |`;
    })
  ];
  if (report.agentWarnings?.length) {
    lines.push("", "## Agent discovery warnings", "");
    for (const warning of report.agentWarnings) {
      lines.push(`- ${warning.agentKey}: ${warning.message}`);
    }
  }
  if (report.results.some((result) => !result.cleanup?.ok)) {
    lines.push("", "## Cleanup warnings", "");
    for (const result of report.results.filter((item) => !item.cleanup?.ok)) {
      lines.push(`- ${result.key}: ${result.cleanup?.error || "temporary chat cleanup failed"}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function writeReport(report, reportRoot, reportSuffix = "-all-models") {
  const suffix = String(reportSuffix || "-all-models")
    .replace(/[^A-Za-z0-9._-]/gu, "-")
    .replace(/^-+/u, "")
    .slice(0, 80) || "all-models";
  const runRoot = path.join(
    reportRoot,
    `${timestampSlug(report.startedAt)}-${suffix}`
  );
  fs.mkdirSync(runRoot, { recursive: true });
  const reportFiles = {
    json: path.join(runRoot, "report.json"),
    markdown: path.join(runRoot, "report.md"),
    csv: path.join(runRoot, "report.csv")
  };
  const finalReport = { ...report, reportFiles };
  fs.writeFileSync(reportFiles.json, `${JSON.stringify(finalReport, null, 2)}\n`, "utf8");
  fs.writeFileSync(reportFiles.markdown, renderMarkdown(finalReport), "utf8");
  const csvRows = [
    ["appName", "appVersion", "model", "modelKey", "provider", "agent", "agentKey", "reasoningEffort", "reasoningEffortLabel", "status", "latencyMs", "errorCode", "errorMessage", "response"],
    ...finalReport.results.map((result) => [
      finalReport.appName,
      finalReport.appVersion,
      result.modelName || result.name,
      result.modelKey || result.key,
      result.provider,
      result.agentName,
      result.agentKey,
      result.reasoningEffort || "",
      result.reasoningEffortLabel || "",
      result.status,
      result.latencyMs,
      result.error?.code || "",
      result.error?.message || "",
      result.response || ""
    ])
  ];
  fs.writeFileSync(
    reportFiles.csv,
    csvRows.map((row) => row.map((value) => `"${String(value ?? "").replace(/"/gu, '""')}"`).join(",")).join("\r\n"),
    "utf8"
  );
  return finalReport;
}

export async function runFullAudit({
  platformUrl,
  token = "",
  tokenFile = "",
  timeoutMs = DEFAULT_TIMEOUT_MS,
  agentKey = DEFAULT_AGENT_KEY,
  appName = "CuteJ",
  appVersion = "",
  appPath = "",
  message = AUDIT_MESSAGE,
  signal,
  reportRoot,
  homeDir = os.homedir(),
  fetchImpl = fetch,
  discovery,
  reportSuffix,
  auditChatsVisible = true,
  maxConcurrency = DEFAULT_MAX_CONCURRENCY,
  keepProbeChats = true,
  onProgress = () => {}
}) {
  if (!reportRoot) throw new Error("Report root is required.");
  const connection = createConnection({
    platformUrl,
    token,
    tokenFile,
    timeoutMs,
    fetchImpl
  }, homeDir);
  let catalog = discovery || null;
  if (!catalog) {
    onProgress({
      phase: "discovering",
      message: "正在发现全部智能体和模型",
      percent: 0
    });
    catalog = await discoverAllTargets({
      ...connection,
      homeDir,
      fetchImpl,
      preferredAgentKey: agentKey
    });
  }
  const targets = catalog.targets;
  const reasoningEfforts = Array.isArray(catalog.reasoningEfforts) && catalog.reasoningEfforts.length
    ? catalog.reasoningEfforts
    : REASONING_EFFORTS;
  const workItems = [];
  for (const target of targets) {
    for (const effort of reasoningEfforts) {
      workItems.push({ target, effort });
    }
  }
  const limit = Math.max(1, Math.min(Number(maxConcurrency) || DEFAULT_MAX_CONCURRENCY, workItems.length));
  const startedAt = new Date().toISOString();
  onProgress({
    phase: "running",
    message: `已发现 ${targets.length} 个模型，按 ${reasoningEfforts.length} 档思考强度、最多 ${limit} 项并发开始验证（共 ${workItems.length} 项）`,
    percent: 2,
    total: workItems.length,
    models: targets.length,
    agentsScanned: catalog.agentsScanned
  });
  const results = new Array(workItems.length);
  let completed = 0;
  let cursor = 0;

  async function runItem(index) {
    const item = workItems[index];
    if (signal?.aborted) {
      results[index] = {
        key: item.target.model.key,
        name: item.target.model.name || item.target.model.key,
        modelKey: String(item.target.model.key),
        modelName: String(item.target.model.name || item.target.model.key),
        provider: item.target.model.provider || "",
        agentKey: item.target.agentKey,
        agentName: item.target.agentName,
        reasoningEffort: item.effort.key,
        reasoningEffortLabel: item.effort.label,
        status: "canceled",
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        latencyMs: 0,
        response: "",
        error: null,
        chatId: "",
        cleanup: { ok: true, error: "" }
      };
      completed += 1;
      return;
    }
    const result = await probeModel({
      connection,
      target: item.target,
      message,
      signal,
      reasoningEffort: item.effort.key,
      hidden: !auditChatsVisible,
      keepProbeChats
    });
    results[index] = result;
    completed += 1;
    onProgress({
      phase: "running",
      message: `并发测试中：${completed}/${workItems.length} 完成 · ${result.modelName} [${result.reasoningEffortLabel}]${result.status === "passed" ? " 通过" : result.status === "canceled" ? " 已取消" : " 失败"}`,
      percent: Math.round((completed / workItems.length) * 98) + 2,
      done: completed,
      total: workItems.length,
      models: targets.length,
      result
    });
  }

  async function worker() {
    while (cursor < workItems.length) {
      const index = cursor;
      cursor += 1;
      await runItem(index);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  const summary = {
    ...summarize(results),
    models: targets.length
  };
  const status = summary.failed > 0
    ? "FAIL"
    : signal?.aborted || summary.canceled > 0
      ? "CANCELED"
      : "PASS";
  const report = writeReport({
    schemaVersion: 2,
    status,
    appName,
    appVersion,
    appPath,
    platformUrl: connection.platformUrl,
    defaultAgentKey: catalog.preferredAgentKey,
    defaultAgentName: catalog.preferredAgentName,
    agentsScanned: catalog.agentsScanned,
    agentWarnings: catalog.agentWarnings,
    models: targets.map((target) => ({
      key: target.model.key,
      name: target.model.name || target.model.key,
      provider: target.model.provider || "",
      agentKey: target.agentKey,
      agentName: target.agentName,
      supportedEfforts: target.supportedEfforts || []
    })),
    reasoningEfforts: reasoningEfforts.map((effort) => ({
      key: effort.key,
      label: effort.label
    })),
    message,
    startedAt,
    finishedAt: new Date().toISOString(),
    summary,
    results
  }, reportRoot, reportSuffix);
  onProgress({
    phase: status === "PASS" ? "complete" : "failed",
    message: status === "PASS"
      ? `全部完成：${summary.passed}/${summary.total} 项通过（${summary.models} 个模型 × ${reasoningEfforts.length} 档思考强度）`
      : `审计结束：${summary.failed} 项失败，${summary.canceled} 项取消（${summary.models} 个模型 × ${reasoningEfforts.length} 档思考强度）`,
    percent: 100,
    done: results.length,
    total: workItems.length,
    models: targets.length
  });
  return report;
}
