const ACTION_PATH = "/__desktop/actions/call";
const APP_CONFIG_PATH = "/__desktop/app-config.json";
const USER_CONFIG_PATH = "/__desktop/user-config.json";

export class DesktopBridgeError extends Error {
  constructor(action, code, message, details) {
    super(message || code || "Desktop Bridge request failed");
    this.name = "DesktopBridgeError";
    this.action = action || "unknown";
    this.code = code || "action_failed";
    if (details !== undefined) this.details = details;
  }
}

// All hosts serve these exact SDK bytes. Only bootstrap data and server adapters differ.
const pageConfiguration = typeof document === "undefined" ? { authSession: true } : await (async () => {
  const response = await fetch("/__desktop/bootstrap.json", { credentials: "same-origin", cache: "no-store", redirect: "error" });
  const value = await response.json();
  if (!response.ok || typeof value.csrfToken !== "string" || !value.csrfToken || typeof value.authSession !== "boolean") {
    throw new DesktopBridgeError("page.session", "app_grant_required", "Application session is unavailable.");
  }
  return value;
})();
async function pageHeaders() {
  return pageConfiguration.csrfToken ? { "X-WebApp-CSRF": pageConfiguration.csrfToken } : {};
}

async function call(action, args = {}, transport, signal) {
  let body;
  try {
    body = JSON.stringify({ action, args });
  } catch {
    throw new DesktopBridgeError(action, "invalid_args", "Desktop Bridge arguments must be JSON serializable.");
  }
  let response;
  try {
    signal?.throwIfAborted();
    signal?.throwIfAborted();
    response = await fetch(["assistant.upload", "agent.upload"].includes(action) ? (transport ? transport.url.replace(/actions\/call$/u, "uploads") : "/__desktop/assistant/uploads") : transport?.url || ACTION_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(transport ? { Authorization: "Bearer " + transport.token } : await pageHeaders()) },
      credentials: transport ? "omit" : "same-origin", redirect: "error", signal,
      body
    });
  } catch (error) {
    if (error instanceof DesktopBridgeError) throw error;
    throw new DesktopBridgeError(
      action,
      "bridge_unavailable",
      "Desktop Bridge is unavailable.",
      { cause: error?.name || "Error" }
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new DesktopBridgeError(action, "invalid_response", "Desktop Bridge returned an invalid response.");
  }
  if (!response.ok || !payload?.ok) {
    throw new DesktopBridgeError(
      payload?.action || action,
      payload?.error?.code || "action_failed",
      payload?.error?.message || "Desktop Bridge request failed with HTTP " + response.status + ".",
      payload?.error?.details
    );
  }
  return payload.result;
}

function reserved(action) {
  return async function reservedDesktopCapability() {
    throw new DesktopBridgeError(
      action,
      "not_supported",
      "This capability is unavailable in the current host."
    );
  };
}

async function listCapabilities() {
  return call("desktop.capabilities.list");
}

async function getAppConfig() {
  let response;
  try {
    response = await fetch(APP_CONFIG_PATH, { headers: { "Accept": "application/json" } });
  } catch (error) {
    throw new DesktopBridgeError(
      "desktop.app.getConfig",
      "bridge_unavailable",
      "WebApp configuration is unavailable.",
      { cause: error?.name || "Error" }
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new DesktopBridgeError(
      "desktop.app.getConfig",
      "invalid_response",
      "Desktop returned an invalid WebApp configuration."
    );
  }
  if (!response.ok || !payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new DesktopBridgeError(
      "desktop.app.getConfig",
      "invalid_response",
      "Desktop returned an invalid WebApp configuration."
    );
  }
  const appConfig = payload.appConfig;
  if (!appConfig || typeof appConfig !== "object" || Array.isArray(appConfig)) {
    throw new DesktopBridgeError(
      "desktop.app.getConfig",
      "invalid_response",
      "Desktop returned an invalid appConfig."
    );
  }
  return appConfig;
}

async function getUserConfig() {
  let response;
  try {
    response = await fetch(USER_CONFIG_PATH, { headers: { "Accept": "application/json" } });
  } catch (error) {
    throw new DesktopBridgeError(
      "desktop.app.getUserConfig",
      "bridge_unavailable",
      "WebApp user configuration is unavailable.",
      { cause: error?.name || "Error" }
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new DesktopBridgeError(
      "desktop.app.getUserConfig",
      "invalid_response",
      "Desktop returned an invalid WebApp user configuration."
    );
  }
  const values = payload?.values;
  if (!response.ok || !values || typeof values !== "object" || Array.isArray(values)) {
    throw new DesktopBridgeError(
      "desktop.app.getUserConfig",
      "invalid_response",
      "Desktop returned an invalid WebApp user configuration."
    );
  }
  return values;
}

// Uses the visitor's preload, including when this module is served by Tunnel.
// Never call the publisher's HTTP action bridge to obtain a visitor identity.
function visitorAuthBridge() {
  const bridge = globalThis._DESKTOP_AUTH_;
  return pageConfiguration.authSession && typeof bridge?.createSession === "function" ? bridge : undefined;
}
export const auth = Object.freeze({
  isAvailable() {
    return Boolean(visitorAuthBridge());
  },
  async createSession(input) {
    const bridge = visitorAuthBridge();
    if (!bridge || typeof bridge.createSession !== "function") {
      throw new DesktopBridgeError("auth.createSession", "unavailable", "Open this application in Desktop to sign in.");
    }
    const result = await bridge.createSession(input);
    if (!result?.ok) throw new DesktopBridgeError("auth.createSession", result?.error?.code || "exchange_failed", result?.error?.message || "Sign-in failed.");
    return { ok: true };
  }
});

export const desktop = Object.freeze({
  requestAccess: (input) => {
    return call("desktop.requestAccess", input);
  },
  authenticateConnector: (input) => {
    if (!navigator.userActivation?.isActive) throw new DesktopBridgeError("desktop.authenticateConnector", "user_gesture_required", "Click to sign in to the connector.");
    return call("desktop.authenticateConnector", input);
  },
  app: Object.freeze({
    getConfig: getAppConfig,
    getUserConfig
  }),
  chat: Object.freeze({
    open: (input) => call("desktop.chat.open", input),
    embed: (input) => call("desktop.chat.embed", input)
  }),
  copilot: Object.freeze({
    get: () => call("desktop.copilot.get"),
    open: () => call("desktop.copilot.open"),
    close: () => call("desktop.copilot.close")
  }),
  theme: Object.freeze({
    get: () => call("desktop.theme.get"),
    set: (input) => call("desktop.theme.set", input)
  }),
  locale: Object.freeze({
    get: () => call("desktop.locale.get"),
    set: (input) => call("desktop.locale.set", input)
  }),
  capabilities: Object.freeze({
    list: listCapabilities,
    async has(id) {
      const result = await listCapabilities();
      return result.capabilities.some((capability) =>
        capability.id === id && capability.status === "available" && capability.declared === true
      );
    }
  }),
    browser: Object.freeze({
      openExternal: (input) => call("desktop.browser.openExternal", input)
    }),
    dialog: Object.freeze({
      selectFiles: (input = {}) => call("desktop.dialog.selectFiles", input),
      selectDirectory: () => call("desktop.dialog.selectDirectory"),
      selectSavePath: (input = {}) => call("desktop.dialog.selectSavePath", input)
    }),
    microphone: Object.freeze({
      getPermission: () => call("desktop.microphone.getPermission"),
      requestAccess: () => call("desktop.microphone.requestAccess"),
      async open(constraints = {}) {
        await call("desktop.microphone.requestAccess");
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new DesktopBridgeError(
            "desktop.microphone.open",
            "unavailable",
            "Microphone capture is unavailable in this WebApp."
          );
        }
        if (!constraints || typeof constraints !== "object" || Array.isArray(constraints)) {
          throw new DesktopBridgeError(
            "desktop.microphone.open",
            "invalid_args",
            "Microphone constraints must be an object."
          );
        }
        try {
          return await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, ...constraints },
            video: false
          });
        } catch (error) {
          const permissionDenied = error?.name === "NotAllowedError" || error?.name === "SecurityError";
          throw new DesktopBridgeError(
            "desktop.microphone.open",
            permissionDenied ? "permission_denied" : "media_unavailable",
            permissionDenied ? "Microphone permission was denied." : "Microphone capture failed.",
            { cause: error?.name || "Error" }
          );
        }
      }
    }),
    clipboard: Object.freeze({
      writeText: (input) => call("desktop.clipboard.writeText", input),
      readText: reserved("desktop.clipboard.readText")
    }),
    notification: Object.freeze({
      show: (input) => call("desktop.notification.show", input)
    }),
    screen: Object.freeze({
      capture: reserved("desktop.screen.capture")
    }),
    file: Object.freeze({
      reveal: reserved("desktop.file.reveal")
    }),
    window: Object.freeze({
      getState: reserved("desktop.window.getState"),
      minimize: reserved("desktop.window.minimize"),
      maximize: reserved("desktop.window.maximize"),
      restore: reserved("desktop.window.restore"),
      close: reserved("desktop.window.close")
    }),
    camera: Object.freeze({
      getPermission: reserved("desktop.camera.getPermission"),
      requestAccess: reserved("desktop.camera.requestAccess"),
      open: reserved("desktop.camera.open")
    }),
    share: Object.freeze({
      open: reserved("desktop.share.open")
    })
});

function executeJson(value, seen = new Set(), depth = 0) {
  if (depth > 64) throw Error("JSON is too deeply nested.");
  if (value === null || typeof value === "boolean" || typeof value === "string") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (!value || typeof value !== "object" || seen.has(value) || Object.getOwnPropertySymbols(value).length ||
      (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))) throw Error("Use standard JSON values.");
  seen.add(value);
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) throw Error("Use dense JSON arrays.");
    for (const item of value) executeJson(item, seen, depth + 1);
  } else {
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
      if (!descriptor.enumerable || !Object.hasOwn(descriptor, "value")) throw Error("Use JSON data properties.");
      if (depth === -1 && key === "input" && descriptor.value === undefined) continue;
      executeJson(descriptor.value, seen, depth + 1);
    }
  }
  seen.delete(value);
}

async function executeNodeRequest(transport, body, signal) {
  // Only the managed backend loads Node; page SDK clients never resolve this import.
  const { request } = await import("node:http");
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = request(transport.url, { method: "POST", signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + transport.token } }, res => {
      const chunks = []; let size = 0;
      res.on("data", chunk => {
        size += chunk.length;
        if (size > 1024 * 1024 + 4096) {
          req.destroy(new DesktopBridgeError("assistant.execute", "assistant_result_too_large", "Execution result is too large."));
        } else chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("end", () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300,
        json: async () => JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

async function executeAssistant(input, { signal } = {}, transport, action = "assistant.execute") {
  let body;
  try {
    executeJson(input, new Set(), -1);
    if (!input || Array.isArray(input) || typeof input !== "object" ||
        Object.keys(input).some(key => !["message", "input", "outputSchema", "agentKey", "chatId", "references"].includes(key)) ||
        typeof input.message !== "string" || !input.message.trim() ||
        !input.outputSchema || Array.isArray(input.outputSchema) || input.outputSchema.type !== "object") throw Error("Use message, input and an object outputSchema.");
    if (input.agentKey !== undefined && (typeof input.agentKey !== "string" || !input.agentKey.trim() || input.agentKey.length > 256)) throw Error("Invalid agentKey.");
    if (input.chatId !== undefined && (typeof input.chatId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(input.chatId))) throw Error("Invalid chatId.");
    if (input.references !== undefined && (!Array.isArray(input.references) || !input.references.every(ref => {
      if (!ref || Array.isArray(ref) || typeof ref !== "object") return false;
      return Object.entries(ref).every(([key, value]) => {
        if (["annotationIndex", "sizeBytes"].includes(key)) return Number.isSafeInteger(value);
        if (key === "meta") return value !== null && typeof value === "object" && !Array.isArray(value);
        return ["id", "type", "text", "annotation", "name", "path", "mimeType", "url", "sha256"].includes(key) && typeof value === "string";
      });
    }))) throw Error("Invalid references.");
    if (input.message.length > 12000) throw new DesktopBridgeError(action, "assistant_message_too_long", "Assistant message exceeds 12000 characters.");
    if (new TextEncoder().encode(JSON.stringify(input.outputSchema)).length > 65536) throw Error("Schema exceeds 64 KiB.");
    const checkFile = node => {
      if (!node || typeof node !== "object") return;
      if (Object.hasOwn(node, "$file")) throw Error("File inputs are not supported.");
      Object.values(node).forEach(checkFile);
    };
    checkFile(input.input);
    body = JSON.stringify({ action, args: input });
    if (new TextEncoder().encode(body).length > (transport ? 262144 : 65536)) throw Error("Execution request exceeds the bridge body limit.");
  } catch (error) {
    if (error instanceof DesktopBridgeError) throw error;
    throw new DesktopBridgeError(action, "invalid_args", error.message || "Invalid execution arguments.");
  }
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 615000);
  timer.unref?.();
  const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  try {
    combined.throwIfAborted();
    const response = transport ? await executeNodeRequest(transport, body, combined) :
      await fetch(ACTION_PATH, { method: "POST", headers: { "Content-Type": "application/json", ...await pageHeaders() },
        body, credentials: "same-origin", redirect: "error", signal: combined });
    const payload = await response.json();
    combined.throwIfAborted();
    if (!response.ok || !payload?.ok) throw new DesktopBridgeError(action, payload?.error?.code || "action_failed",
      payload?.error?.message || "Assistant execution failed.", payload?.error?.details);
    const result = payload.result;
    if (typeof result?.chatId !== "string" || !result.chatId ||
        !(result.status === "success" && result.output && typeof result.output === "object" && !Array.isArray(result.output) ||
          result.status === "failure" && typeof result.reason === "string" && result.reason.trim())) {
      throw new DesktopBridgeError(action, "invalid_response", "Invalid execution result.");
    }
    return result;
  } catch (error) {
    if (combined.aborted) throw new DesktopBridgeError(action, signal?.aborted ? "cancelled" : "assistant_timeout", "Assistant execution ended.");
    if (error instanceof DesktopBridgeError) throw error;
    throw new DesktopBridgeError(action, error instanceof SyntaxError ? "invalid_response" : "bridge_unavailable", "Assistant execution is unavailable.");
  } finally { clearTimeout(timer); }
}

function createAssistantMethods(call, execute) {
return Object.freeze({
  agents: Object.freeze({ list: () => call("assistant.agents.list") }),
  execute,
  async upload({ file, chatId, name, agentKey }, { signal } = {}) {
    if (!(file instanceof Blob) || file.size > 64 * 1024 * 1024) throw new DesktopBridgeError("assistant.upload", "invalid_args", "Use a Blob up to 64 MiB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return call("assistant.upload", { ...(chatId ? { chatId } : {}), ...(agentKey !== undefined ? { agentKey } : {}), name: name || file.name || "attachment.bin", mimeType: file.type || "application/octet-stream", dataBase64: btoa(binary) }, signal);
  },
  resource: Object.freeze({ async read(input, { signal } = {}) {
    const result = await call("assistant.resource.read", input, signal);
    if (typeof result?.dataBase64 !== "string") throw new DesktopBridgeError("assistant.resource.read", "invalid_response", "Invalid resource response.");
    return new Blob([Uint8Array.from(atob(result.dataBase64), value => value.charCodeAt(0))]).stream();
  } }),
  interrupt: (input) => call("assistant.interrupt", input),
  steer: (input) => call("assistant.steer", input),
  send: (input) => call("assistant.send", input),
  submit: (input) => call("assistant.submit", input),
  stop: (input) => call("assistant.stop", input),
  async *subscribe(input, { signal } = {}) {
    let cursor = input.cursor || 0;
    while (!signal?.aborted) {
      const result = await call("assistant.events", { runId: input.runId, cursor }, signal);
      for (const event of result.events) { if (signal?.aborted) return; yield event; }
      cursor = result.cursor;
      if (result.terminal) return;
      await new Promise(resolve => {
        const done = () => { clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); };
        const timer = setTimeout(done, 500);
        signal?.addEventListener("abort", done, { once: true });
      });
    }
  },
  chat: (input) => call("assistant.chat", typeof input === "string" ? { message: input } : input)
});
}

const DIRECT_TOOL_ACTION = "tool.invoke";
const DIRECT_TOOL_IMAGE_BYTES = 16 * 1024 * 1024;
const DIRECT_TOOL_AUDIO_BYTES = 24 * 1024 * 1024;
const DIRECT_TOOL_JSON_BYTES = 64 * 1024;
const DIRECT_TOOL_FIELDS = Object.freeze({
  image_generate: ["prompt", "size"],
  image_edit: ["prompt", "image", "mask"],
  vision_recognize: ["image", "mode", "prompt"],
  speech_generate: ["text", "voice", "format"]
});

async function readToolResult(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_response", "Tool response has no body.");
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_response", "Tool response is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return chunks;
}

async function readToolJSON(response) {
  const bytes = await readToolResult(response, DIRECT_TOOL_JSON_BYTES);
  try { return JSON.parse(await new Blob(bytes).text()); }
  catch { throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_response", "Tool response is invalid."); }
}

/**
 * @overload
 * @param {{toolName: "image_generate", arguments: {prompt: string, size?: string}}} input
 * @param {{signal?: AbortSignal}} [options]
 * @param {{toolUrl: string, token: string}} [transport]
 * @returns {Promise<{callId: string, image: Blob}>}
 */
/**
 * @overload
 * @param {{toolName: "image_edit", arguments: {prompt: string, image: Blob, mask?: Blob}}} input
 * @param {{signal?: AbortSignal}} [options]
 * @param {{toolUrl: string, token: string}} [transport]
 * @returns {Promise<{callId: string, image: Blob}>}
 */
/**
 * @overload
 * @param {{toolName: "vision_recognize", arguments: {image: Blob, mode?: "describe" | "ocr", prompt?: string}}} input
 * @param {{signal?: AbortSignal}} [options]
 * @param {{toolUrl: string, token: string}} [transport]
 * @returns {Promise<{callId: string, text: string, truncated?: boolean}>}
 */
/**
 * @overload
 * @param {{toolName: "speech_generate", arguments: {text: string, voice?: string, format?: string}}} input
 * @param {{signal?: AbortSignal}} [options]
 * @param {{toolUrl: string, token: string}} [transport]
 * @returns {Promise<{callId: string, audio: Blob}>}
 */
async function invokeTool(input, { signal } = {}, transport) {
  const toolName = input?.toolName;
  const args = input?.arguments;
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => key !== "toolName" && key !== "arguments") ||
      typeof toolName !== "string" || !Object.hasOwn(DIRECT_TOOL_FIELDS, toolName) ||
      !args || typeof args !== "object" || Array.isArray(args) ||
      Object.keys(args).some(key => !DIRECT_TOOL_FIELDS[toolName].includes(key) ||
        (key !== "image" && key !== "mask" && typeof args[key] !== "string"))) {
    throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_arguments", "Invalid tool name or arguments.");
  }
  const { image: inputImage, mask: inputMask, ...fields } = args;
  if (toolName === "image_edit" && !fields.prompt?.trim()) {
    throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_arguments", "Image editing requires a prompt.");
  }
  const request = JSON.stringify({ toolName, arguments: fields });
  if (new TextEncoder().encode(request).byteLength > DIRECT_TOOL_JSON_BYTES) {
    throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "payload_too_large", "Tool arguments are too large.");
  }
  let body = request;
  if (toolName === "vision_recognize" || toolName === "image_edit") {
    if (!(inputImage instanceof Blob) || inputImage.size === 0) {
      const message = toolName === "vision_recognize"
        ? "Vision recognition requires a non-empty image Blob."
        : "Image editing requires a non-empty image Blob.";
      throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_arguments", message);
    }
    if (inputImage.size > DIRECT_TOOL_IMAGE_BYTES) {
      throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "payload_too_large", "The image is too large.");
    }
    body = new FormData();
    body.append("request", request);
    body.append("image", inputImage, "image");
    if (toolName === "image_edit" && inputMask !== undefined) {
      if (!(inputMask instanceof Blob) || inputMask.size === 0 || (inputMask.type && inputMask.type !== "image/png")) {
        throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_arguments", "The mask must be a non-empty PNG Blob.");
      }
      if (inputMask.size > DIRECT_TOOL_IMAGE_BYTES) {
        throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "payload_too_large", "The mask is too large.");
      }
      body.append("mask", inputMask, "mask.png");
    }
  }
  const headers = transport ? { Authorization: "Bearer " + transport.token } : await pageHeaders();
  if (typeof body === "string") headers["Content-Type"] = "application/json";

  try {
    signal?.throwIfAborted();
    const response = await fetch(transport?.toolUrl || "/__desktop/tools/invoke", {
      method: "POST", body, headers, signal, credentials: transport ? "omit" : "same-origin", redirect: "error"
    });
    const mimeType = (response.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
    if (!response.ok) {
      if (mimeType !== "application/json") {
        throw new DesktopBridgeError(DIRECT_TOOL_ACTION, response.status === 404 ? "not_supported" : "bridge_unavailable", "Tool endpoint is unavailable.");
      }
      const payload = await readToolJSON(response);
      throw new DesktopBridgeError(DIRECT_TOOL_ACTION, payload?.error?.code || "action_failed",
        payload?.error?.message || "Tool invocation failed.", payload?.error?.details);
    }
    if (toolName === "vision_recognize" && mimeType === "application/json") {
      const result = await readToolJSON(response);
      signal?.throwIfAborted();
      if (typeof result?.callId === "string" && result.callId && typeof result.text === "string" &&
          (result.truncated === undefined || typeof result.truncated === "boolean")) {
        return { callId: result.callId, text: result.text, ...(result.truncated === undefined ? {} : { truncated: result.truncated }) };
      }
    } else {
      const callId = response.headers.get("x-tool-call-id");
      const kind = (toolName === "image_generate" || toolName === "image_edit") ? "image" : toolName === "speech_generate" ? "audio" : "";
      if (callId && kind && mimeType.startsWith(kind + "/")) {
        const bytes = await readToolResult(response, kind === "image" ? DIRECT_TOOL_IMAGE_BYTES : DIRECT_TOOL_AUDIO_BYTES);
        signal?.throwIfAborted();
        const blob = new Blob(bytes, { type: mimeType });
        if (blob.size) return { callId, [kind]: blob };
      }
    }
    throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "invalid_response", "Tool response is invalid.");
  } catch (error) {
    if (signal?.aborted) throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "cancelled", "Tool invocation was cancelled.");
    if (error instanceof DesktopBridgeError) throw error;
    throw new DesktopBridgeError(DIRECT_TOOL_ACTION, "bridge_unavailable", "Tool endpoint is unavailable.");
  }
}

function createDataClient(call, execute, transport) {
const tool = Object.freeze({
  list: () => call("tool.list"),
  invoke: (input, options) => invokeTool(input, options, transport)
});
const mcp = Object.freeze({
  async invoke(input, { signal } = {}) {
    try {
      signal?.throwIfAborted();
      const result = await call("mcp.invoke", input, signal);
      signal?.throwIfAborted();
      return result;
    } catch (error) {
      if (signal?.aborted) throw new DesktopBridgeError("mcp.invoke", "cancelled", "MCP invocation was cancelled.");
      throw error;
    }
  }
});
const connector = Object.freeze({
  list: () => call("connector.list"),
  describe: (input) => call("connector.describe", input),
  invoke: (input) => call("connector.invoke", input)
});
const skill = Object.freeze({ list: (input = {}) => call("skill.list", input), describe: (input) => call("skill.describe", input) });
const automation = Object.freeze({
  list: reserved("automation.list"), get: reserved("automation.get"),
  create: reserved("automation.create"), update: reserved("automation.update"),
  pause: reserved("automation.pause"), resume: reserved("automation.resume"), remove: reserved("automation.remove"),
  runs: Object.freeze({ list: reserved("automation.runs.list"), get: reserved("automation.runs.get") })
});
const kanban = Object.freeze({
  boards: Object.freeze({ list: () => call("kanban.boards.list") }),
  issues: Object.freeze({ list: (input = {}) => call("kanban.issues.list", input), get: (input) => call("kanban.issues.get", input) })
});
const artifact = Object.freeze({
  open: (input) => call("artifact.open", input),
  saveAs: (input) => call("artifact.saveAs", input),
  list: (input) => call("artifact.list", input),
  get: (input) => call("artifact.get", input),
  read: async (input) => {
    const result = await call("artifact.read", input);
    if (typeof result?.dataBase64 !== "string") throw new DesktopBridgeError("artifact.read", "invalid_response", "Invalid artifact response.");
    const bytes = Uint8Array.from(atob(result.dataBase64), value => value.charCodeAt(0));
    return new Blob([bytes]).stream();
  }
});
const assistant = createAssistantMethods(call, execute);
const canonicalCall = (action, args, signal) => call({
  "assistant.agents.list": "agent.list", "assistant.chat": "agent.query",
  "assistant.events": "agent.events"
}[action] || action.replace(/^assistant\./u, "agent."), args, signal);
const methods = createAssistantMethods(canonicalCall, (input, options) => execute(input, options, "agent.execute"));
const agent = Object.freeze({
  list: methods.agents.list, query: methods.chat, execute: methods.execute,
  upload: methods.upload, resource: methods.resource, observe: methods.subscribe,
  interrupt: methods.interrupt, steer: methods.steer, send: methods.send, submit: methods.submit
});
return Object.freeze({ connector, skill, automation, kanban, artifact, assistant, agent, mcp, tool });
}
export const { connector, skill, automation, kanban, artifact, assistant, agent, mcp, tool } = createDataClient((action, args, signal) => call(action, args, undefined, signal), (input, options, action) => executeAssistant(input, options, undefined, action));

// Copy the generated bridge.mjs into a managed Node backend. Credentials stay
// in that process and must never be forwarded to frontend code or logs.
export function createBackendClient({ url, token }) {
  const target = new URL(url);
  if (target.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) ||
      target.pathname !== "/webapps" || target.username || target.password || target.search || target.hash ||
      typeof token !== "string" || !token) {
    throw new DesktopBridgeError("backend.init", "invalid_args", "Use Desktop's injected backend bridge configuration.");
  }
  const transport = { url: target.href + "/actions/call", toolUrl: target.href + "/tools/invoke", token };
  const client = createDataClient((action, args, signal) => call(action, args, transport, signal), (input, options, action) => executeAssistant(input, options, transport, action), transport);
  return Object.freeze({ ...client, artifact: Object.freeze({
    list: client.artifact.list, get: client.artifact.get, read: client.artifact.read,
    open: reserved("artifact.open"), saveAs: reserved("artifact.saveAs")
  }) });
}
