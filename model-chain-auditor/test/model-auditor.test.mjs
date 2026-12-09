import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateKeyPairSync, verify } from "node:crypto";
import {
  REASONING_EFFORTS,
  createDesktopLocalToken,
  discoverAllTargets,
  normalizeConfig,
  normalizePlatformUrl,
  resolveToken,
  renderMarkdown,
  runFullAudit,
  summarize
} from "../src/model-auditor.mjs";

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function fakePlatform(options = {}) {
  const requests = [];
  let activeQueries = 0;
  let maxActiveQueries = 0;
  async function fetchImpl(url, init = {}) {
    const parsed = new URL(url);
    requests.push({
      path: parsed.pathname,
      search: parsed.search,
      method: init.method || "GET",
      body: init.body ? JSON.parse(init.body) : null,
      authorization: init.headers?.Authorization || ""
    });
    if (parsed.pathname === "/api/agents") {
      return response({
        code: 0,
        msg: "success",
        data: [
          { key: "agent-a", name: "Agent A", mode: "GENERAL" },
          { key: "agent-b", name: "Agent B", mode: "CODER" },
          { key: "cutej", name: "小君", mode: "GENERAL" }
        ]
      });
    }
    if (parsed.pathname === "/api/model-options") {
      const agentKey = parsed.searchParams.get("agentKey");
      return response({
        code: 0,
        msg: "success",
        data: {
          models: agentKey === "agent-b"
            ? [
                { key: "model-2", name: "Model 2", provider: "provider" },
                { key: "model-3", name: "Model 3", provider: "provider" }
              ]
            : [
                { key: "model-1", name: "Model 1", provider: "provider" },
                { key: "model-2", name: "Model 2", provider: "provider" }
              ]
        }
      });
    }
    if (parsed.pathname === "/api/query") {
      const body = JSON.parse(init.body);
      activeQueries += 1;
      maxActiveQueries = Math.max(maxActiveQueries, activeQueries);
      if (options.queryDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, options.queryDelayMs));
      }
      activeQueries -= 1;
      if (body.model.key === "model-2") {
        return response({
          code: 500,
          msg: "model failed",
          data: {
            error: {
              code: "provider_timeout",
              message: "upstream timeout",
              status: 504
            }
          }
        }, 500);
      }
      return response({
        code: 0,
        msg: "success",
        data: { content: `你好，${body.model.key}` }
      });
    }
    if (parsed.pathname === "/api/chat/delete") {
      return response({ code: 0, msg: "success", data: {} });
    }
    throw new Error(`Unexpected request: ${parsed.pathname}`);
  }
  return {
    fetchImpl,
    requests,
    get maxActiveQueries() {
      return maxActiveQueries;
    }
  };
}

test("normalizes Platform connection values", () => {
  assert.equal(normalizePlatformUrl("http://127.0.0.1:17078/"), "http://127.0.0.1:17078");
  assert.throws(() => normalizePlatformUrl("file:///tmp/demo"), /http/u);
  const config = normalizeConfig({
    platformUrl: "http://127.0.0.1:17078/",
    tokenFile: "",
    timeoutMs: 90_000
  }, "/Users/demo");
  assert.deepEqual(config, {
    schemaVersion: 1,
    platformUrl: "http://127.0.0.1:17078",
    tokenFile: "",
    timeoutMs: 90_000,
    agentKey: "cutej",
    dataHome: "",
    auditChatsVisible: true,
    maxConcurrency: 30,
    keepProbeChats: true
  });
  assert.equal(normalizeConfig({}, "/Users/demo").agentKey, "cutej");
  assert.equal(normalizeConfig({ auditChatsVisible: false }, "/Users/demo").auditChatsVisible, false);
  assert.equal(normalizeConfig({ maxConcurrency: 2 }, "/Users/demo").maxConcurrency, 2);
  assert.throws(() => normalizeConfig({ maxConcurrency: 0 }, "/Users/demo"), /Max concurrency/u);
  assert.equal(normalizeConfig({ keepProbeChats: false }, "/Users/demo").keepProbeChats, false);
  assert.equal(
    normalizeConfig({ agentKey: "coder-tpniz7" }, "/Users/demo").agentKey,
    "coder-tpniz7"
  );
});

test("derives the local Platform token from the Desktop identity without a password", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "model-local-identity-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const identityDir = path.join(home, ".cutej", ".desktop", "secrets", "local-jwt");
  const configDir = path.join(
    home,
    ".cutej",
    ".desktop",
    "config",
    "services",
    "agent-platform",
    "configs"
  );
  fs.mkdirSync(identityDir, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(identityDir, "identity.json"), JSON.stringify({
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
    issuer: "urn:zenmind:desktop-local",
    subject: "app",
    deviceId: "device-test"
  }));
  fs.writeFileSync(path.join(configDir, "desktop-jwt-profile.json"), JSON.stringify({
    version: 1,
    kid: "test-key",
    issuer: "urn:zenmind:desktop-local",
    subject: "app",
    audience: "urn:zenmind:local-app",
    deviceId: "device-test"
  }));

  const now = Date.UTC(2026, 11, 3, 6, 0, 0);
  const generated = createDesktopLocalToken(home, now);
  const resolved = resolveToken({ homeDir: home, now });
  assert.equal(resolved.source, "desktop-local");
  assert.equal(resolved.token, generated.token);

  const [encodedHeader, encodedPayload, signature] = resolved.token.split(".");
  const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString());
  const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString());
  assert.deepEqual(header, { alg: "RS256", typ: "JWT", kid: "test-key" });
  assert.deepEqual(payload, {
    iss: "urn:zenmind:desktop-local",
    sub: "app",
    aud: "urn:zenmind:local-app",
    device_id: "device-test",
    scope: "app",
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + 3600
  });
  assert.equal(verify(
    "RSA-SHA256",
    Buffer.from(`${encodedHeader}.${encodedPayload}`),
    publicKey,
    Buffer.from(signature, "base64url")
  ), true);
});

test("derives the local Platform token from a custom CuteJ data directory (Windows)", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "model-custom-data-"));
  const dataHome = path.join(home, "custom-cutej-data");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const identityDir = path.join(dataHome, ".desktop", "secrets", "local-jwt");
  const configDir = path.join(
    dataHome,
    ".desktop",
    "config",
    "services",
    "agent-platform",
    "configs"
  );
  fs.mkdirSync(identityDir, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(identityDir, "identity.json"), JSON.stringify({
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
    issuer: "urn:zenmind:desktop-local",
    subject: "app",
    deviceId: "device-custom"
  }));
  fs.writeFileSync(path.join(configDir, "desktop-jwt-profile.json"), JSON.stringify({
    version: 1,
    kid: "custom-key",
    issuer: "urn:zenmind:desktop-local",
    subject: "app",
    audience: "urn:zenmind:local-app",
    deviceId: "device-custom"
  }));

  const now = Date.UTC(2026, 11, 3, 6, 0, 0);
  // dataHome 指向自定义目录时可派生 token
  const generated = createDesktopLocalToken(home, now, dataHome);
  assert.ok(generated.token, "custom dataHome should yield a token");
  const resolved = resolveToken({ homeDir: home, dataHome, now });
  assert.equal(resolved.source, "desktop-local");
  assert.equal(resolved.token, generated.token);

  // 不带 dataHome 时默认读 ~/.cutej，找不到自定义目录身份
  const defaultResolved = resolveToken({ homeDir: home, now });
  assert.equal(defaultResolved.token, "");
  assert.notEqual(defaultResolved.source, "desktop-local");

  // normalizeConfig 会展开并保留 dataHome
  const config = normalizeConfig({ dataHome: "~/custom-cutej-data" }, home);
  assert.equal(config.dataHome, path.join(home, "custom-cutej-data"));
  assert.equal(normalizeConfig({}, home).dataHome, "");
});


test("discovers every unique model across all agents and prefers 小君", async () => {
  const platform = fakePlatform();
  const discovery = await discoverAllTargets({
    platformUrl: "http://platform.test",
    token: "test-token",
    tokenFile: "",
    timeoutMs: 10_000,
    homeDir: "/Users/demo",
    fetchImpl: platform.fetchImpl
  });

  assert.equal(discovery.agentsScanned, 3);
  assert.equal(discovery.preferredAgentKey, "cutej");
  assert.equal(discovery.preferredAgentName, "小君");
  assert.deepEqual(discovery.targets.map((target) => [
    target.model.key,
    target.agentKey
  ]), [
    ["model-1", "cutej"],
    ["model-2", "cutej"],
    ["model-3", "agent-b"]
  ]);
  assert.ok(platform.requests.every((request) =>
    request.authorization === "Bearer test-token"));
});

test("one full audit run validates all models and writes final reports", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-auditor-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const platform = fakePlatform({ queryDelayMs: 20 });
  const progress = [];
  const report = await runFullAudit({
    platformUrl: "http://platform.test",
    token: "test-token",
    tokenFile: "",
    timeoutMs: 10_000,
    appName: "CuteJ",
    appVersion: "0.5.70",
    appPath: "/Applications/CuteJ.app",
    reportRoot: root,
    homeDir: "/Users/demo",
    fetchImpl: platform.fetchImpl,
    keepProbeChats: false,
    onProgress(event) {
      progress.push(event);
    }
  });

  assert.equal(report.status, "FAIL");
  assert.equal(report.appName, "CuteJ");
  assert.equal(report.appVersion, "0.5.70");
  assert.equal(report.defaultAgentKey, "cutej");
  assert.equal(report.defaultAgentName, "小君");
  // 3 个模型 × 5 档思考强度 = 15 项；model-2 每档都失败。
  assert.deepEqual(report.summary, {
    total: 15,
    passed: 10,
    failed: 5,
    canceled: 0,
    models: 3
  });
  assert.equal(platform.requests.filter((request) => request.path === "/api/query").length, 15);
  assert.equal(platform.maxActiveQueries, 15);
  assert.equal(platform.requests.filter((request) => request.path === "/api/chat/delete").length, 15);
  const queryBodies = platform.requests
    .filter((request) => request.path === "/api/query")
    .map((request) => request.body);
  assert.ok(queryBodies.length > 0);
  assert.ok(queryBodies.every((body) => body.hidden === false), "default audit chats should be visible (hidden=false)");
  const queryEfforts = new Set(
    platform.requests
      .filter((request) => request.path === "/api/query")
      .map((request) => request.body.model.reasoningEffort)
  );
  assert.deepEqual([...queryEfforts].sort(), ["HIGH", "LOW", "MAX", "MEDIUM", "XHIGH"]);
  assert.equal(report.results.filter((result) => result.reasoningEffort === "LOW").length, 3);
  assert.ok(report.results.every((result) => result.reasoningEffortLabel));
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.models.length, 3);
  assert.ok(report.models.every((model) => Array.isArray(model.supportedEfforts)));
  assert.deepEqual(
    report.reasoningEfforts.map((effort) => effort.label),
    ["低", "中", "高", "超高", "最高"]
  );
  assert.deepEqual(report.reasoningEfforts.map((effort) => effort.key), ["LOW", "MEDIUM", "HIGH", "XHIGH", "MAX"]);
  const markdownText = fs.readFileSync(report.reportFiles.markdown, "utf8");
  assert.match(markdownText, /\| Model \| Effort \| Agent \| Status \| Latency \| Result \|/u);
  assert.match(markdownText, /低 \(LOW\)/u);
  const csvText = fs.readFileSync(report.reportFiles.csv, "utf8");
  assert.match(csvText, /"reasoningEffort"/u);
  assert.match(csvText, /"reasoningEffortLabel"/u);
  assert.match(csvText, /"passed"/u);
  assert.match(csvText, /"Model 1"/u);

  assert.ok(fs.existsSync(report.reportFiles.json));
  assert.ok(fs.existsSync(report.reportFiles.markdown));
  assert.ok(fs.existsSync(report.reportFiles.csv));
  assert.match(renderMarkdown(report), /Model 2/u);
  assert.match(renderMarkdown(report), /provider_timeout/u);
  assert.match(renderMarkdown(report), /App: CuteJ 0\.5\.70/u);
  assert.match(renderMarkdown(report), /Default agent: 小君 \(cutej\)/u);
  assert.ok(progress.some((event) => event.phase === "complete" || event.phase === "failed"));
});

test("auditChatsVisible=false marks probe conversations hidden", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-auditor-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const platform = fakePlatform();
  const report = await runFullAudit({
    platformUrl: "http://platform.test",
    token: "test-token",
    tokenFile: "",
    timeoutMs: 10_000,
    reportRoot: root,
    homeDir: "/Users/demo",
    fetchImpl: platform.fetchImpl,
    auditChatsVisible: false,
    discovery: {
      platformUrl: "http://platform.test",
      agentsScanned: 1,
      preferredAgentKey: "cutej",
      preferredAgentName: "小君",
      reasoningEfforts: [{ key: "LOW", label: "低" }],
      targets: [{
        model: { key: "model-1", name: "Model 1", provider: "provider" },
        agentKey: "cutej",
        agentName: "小君"
      }]
    }
  });
  assert.equal(report.status, "PASS");
  const queries = platform.requests.filter((request) => request.path === "/api/query");
  assert.equal(queries.length, 1);
  assert.equal(queries[0].body.hidden, true);
});

test("maxConcurrency limits how many probes run at once", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-auditor-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const platform = fakePlatform({ queryDelayMs: 30 });
  const report = await runFullAudit({
    platformUrl: "http://platform.test",
    token: "test-token",
    tokenFile: "",
    timeoutMs: 10_000,
    reportRoot: root,
    homeDir: "/Users/demo",
    fetchImpl: platform.fetchImpl,
    maxConcurrency: 2,
    discovery: {
      platformUrl: "http://platform.test",
      agentsScanned: 1,
      preferredAgentKey: "cutej",
      preferredAgentName: "小君",
      reasoningEfforts: REASONING_EFFORTS,
      targets: [{
        model: { key: "model-1", name: "Model 1", provider: "provider" },
        agentKey: "cutej",
        agentName: "小君"
      }]
    }
  });
  assert.equal(report.status, "PASS");
  assert.equal(platform.requests.filter((request) => request.path === "/api/query").length, 5);
  assert.equal(platform.maxActiveQueries, 2);
  // 默认保留对话：不应发起任何临时对话删除请求。
  assert.equal(platform.requests.filter((request) => request.path === "/api/chat/delete").length, 0);
});

test("summarizes results without manual model selection", () => {
  assert.deepEqual(summarize([
    { status: "passed" },
    { status: "failed" },
    { status: "canceled" }
  ]), {
    total: 3,
    passed: 1,
    failed: 1,
    canceled: 1
  });
  const html = fs.readFileSync(
    path.join(process.cwd(), "src", "public", "index.html"),
    "utf8"
  );
  const styles = fs.readFileSync(
    path.join(process.cwd(), "src", "public", "styles.css"),
    "utf8"
  );
  assert.match(html, /开始审计/u);
  assert.match(html, /发现全部模型/u);
  assert.match(html, /低 \/ 中 \/ 高 \/ 超高 \/ 最高/u);
  assert.doesNotMatch(html, /<select/u);
  assert.equal((html.match(/id="startButton"/gu) || []).length, 1);
  assert.equal((html.match(/id="discoverButton"/gu) || []).length, 1);
  assert.match(html, /id="resultDialog"/u);
  assert.match(html, /id="agentKey"/u);
  assert.match(html, /默认智能体/u);
  assert.match(styles, /grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/u);
  assert.match(styles, /catalog-list/u);
});

test("discovers models when platform wraps agents/models in nested containers (Windows-style)", async () => {
  const platform = fakePlatform();
  const originalFetch = platform.fetchImpl;
  platform.fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/agents") {
      return response({
        code: 0,
        msg: "success",
        data: {
          agents: [
            { agentKey: "w-agent", agentName: "Windows Agent", mode: "GENERAL" },
            { key: "cutej", name: "小君", mode: "GENERAL" }
          ]
        }
      });
    }
    if (parsed.pathname === "/api/model-options") {
      return response({
        code: 0,
        msg: "success",
        data: {
          modelList: [
            { id: "w-model-1", title: "Windows Model 1", provider: "provider" },
            { modelId: "w-model-2", name: "Windows Model 2", provider: "provider" }
          ]
        }
      });
    }
    return originalFetch(url, init);
  };
  const discovery = await discoverAllTargets({
    platformUrl: "http://platform.test",
    token: "test-token",
    tokenFile: "",
    timeoutMs: 10_000,
    homeDir: "/Users/demo",
    fetchImpl: platform.fetchImpl
  });
  assert.ok(discovery.targets.length >= 2, "should discover models from wrapped containers");
  const keys = discovery.targets.map((target) => target.model.key);
  assert.ok(keys.includes("w-model-1") && keys.includes("w-model-2"));
  assert.equal(discovery.agentsScanned, 2, "all agents discovered, including agentKey-style agents");
  assert.ok(discovery.agentWarnings.length === 0, "no warnings when wrapped containers parse cleanly");
});

test("reports detailed warnings when no models can be discovered", async () => {
  const platform = fakePlatform();
  const originalFetch = platform.fetchImpl;
  platform.fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/agents") {
      return response({ code: 0, msg: "success", data: { weird: true } });
    }
    return originalFetch(url, init);
  };
  let caught = null;
  try {
    await discoverAllTargets({
      platformUrl: "http://platform.test",
      token: "test-token",
      tokenFile: "",
      timeoutMs: 10_000,
      homeDir: "/Users/demo",
      fetchImpl: platform.fetchImpl
    });
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, "should throw when no models discovered");
  assert.match(caught.message, /未发现可用模型/u);
  assert.match(caught.message, /智能体列表为空/u);
  assert.ok(Array.isArray(caught.warnings) && caught.warnings.length > 0);
  assert.ok(caught.diagnostics?.agentList?.shape, "diagnostics should include agent list response shape");
});

test("exposes raw response samples and status codes in discovery diagnostics", async () => {
  const platform = fakePlatform();
  const originalFetch = platform.fetchImpl;
  platform.fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/agents") {
      return response({
        code: 0,
        msg: "success",
        data: {
          agents: [
            { agentKey: "w-agent", agentName: "Windows Agent", mode: "GENERAL" }
          ]
        }
      });
    }
    if (parsed.pathname === "/api/model-options") {
      return response({
        code: 0,
        msg: "success",
        data: {
          modelList: [
            { id: "w-model-1", title: "Windows Model 1", provider: "provider" }
          ]
        }
      });
    }
    return originalFetch(url, init);
  };
  const discovery = await discoverAllTargets({
    platformUrl: "http://platform.test",
    token: "test-token",
    tokenFile: "",
    timeoutMs: 10_000,
    homeDir: "/Users/demo",
    fetchImpl: platform.fetchImpl
  });
  const agentList = discovery.diagnostics.agentList;
  assert.equal(agentList.status, 200, "diagnostics should carry the HTTP status");
  assert.equal(agentList.shape, "object[agents]", "diagnostics should report the real shape");
  assert.ok(agentList.rawSample, "diagnostics should carry a raw response sample");
  assert.match(agentList.rawSample, /agents/u, "raw sample should contain the real JSON envelope");
  assert.equal(agentList.rawSample.includes("code"), true, "raw sample shows the envelope code field");
  const modelDiag = discovery.diagnostics.agents[0];
  assert.equal(modelDiag.status, 200);
  assert.equal(modelDiag.shape, "object[modelList]");
  assert.match(modelDiag.rawSample, /modelList/u);
});

test("reports a structured warning when /api/agents itself fails", async () => {
  const platform = fakePlatform();
  const originalFetch = platform.fetchImpl;
  platform.fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/agents") {
      return response({ code: 401, msg: "unauthorized", data: { error: { code: "bad_token" } } }, 401);
    }
    return originalFetch(url, init);
  };
  let caught = null;
  try {
    await discoverAllTargets({
      platformUrl: "http://platform.test",
      token: "test-token",
      tokenFile: "",
      timeoutMs: 10_000,
      homeDir: "/Users/demo",
      fetchImpl: platform.fetchImpl
    });
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, "should throw when agents request fails");
  assert.match(caught.message, /未发现可用模型/u);
  assert.ok(Array.isArray(caught.warnings) && caught.warnings.length > 0);
  assert.match(caught.warnings[0].message, /api\/agents 请求失败/u);
  assert.equal(caught.warnings[0].status, 401, "warning should carry the HTTP status from the failed request");
});
