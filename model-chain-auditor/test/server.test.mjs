import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createModelAuditorServer } from "../backend/server.mjs";

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}

function sendJson(res, data, status = 200) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function createFakePlatform(options = {}) {
  let queryCounter = 0;
  const platform = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (!options.acceptAnyToken && req.headers.authorization !== "Bearer test-token") {
      sendJson(res, { error: "unauthorized" }, 401);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/agents") {
      sendJson(res, {
        code: 0,
        msg: "success",
        data: [{ key: "cutej", name: "小君", mode: "GENERAL" }]
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/model-options") {
      sendJson(res, {
        code: 0,
        msg: "success",
        data: {
          models: [
            { key: "model-1", name: "Model 1", provider: "provider" },
            { key: "model-2", name: "Model 2", provider: "provider" }
          ]
        }
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/query") {
      if (options.queryDelayStepMs) {
        queryCounter += 1;
        await new Promise((resolve) => setTimeout(resolve, queryCounter * options.queryDelayStepMs));
      } else if (options.queryDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, options.queryDelayMs));
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      platform.queryBodies.push({ modelKey: body.model?.key, hidden: body.hidden });
      sendJson(res, {
        code: 0,
        msg: "success",
        data: { content: `你好，${body.model.key}` }
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/chat/delete") {
      sendJson(res, { code: 0, msg: "success", data: {} });
      return;
    }
    sendJson(res, { error: "not found" }, 404);
  });
  platform.queryBodies = [];
  return platform;
}

function rawHttpRequest(port, pathname, method = "DELETE") {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: "127.0.0.1", port, path: pathname, method },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") })
        );
      }
    );
    req.on("error", reject);
    req.end();
  });
}

test("independent auditor runs all discovered models with one request", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-server-"));
  const platform = createFakePlatform();
  const platformPort = await listen(platform);
  const auditor = createModelAuditorServer({
    homeDir: root,
    configPath: path.join(root, "config.json"),
    reportRoot: path.join(root, "reports"),
    fetchImpl: fetch,
    appMetadata: {
      appName: "CuteJ",
      appVersion: "0.5.70",
      appPath: "/Applications/CuteJ.app"
    }
  });
  const port = await listen(auditor);
  t.after(() => {
    auditor.close();
    platform.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /开始审计/u);
  assert.match(html, /发现全部模型/u);
  assert.doesNotMatch(html, /<select/u);

  const started = await fetch(`${baseUrl}/api/runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000
    })
  });
  assert.equal(started.status, 202);
  const startedBody = await started.json();
  const jobId = startedBody.job.id;

  let job;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/runs/${jobId}`);
    job = (await response.json()).job;
    if (!["queued", "running"].includes(job.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  assert.equal(job.status, "completed");
  assert.equal(job.report.summary.models, 2);
  assert.equal(job.report.summary.total, 10);
  assert.equal(job.report.summary.passed, 10);
  assert.equal(job.report.appVersion, "0.5.70");
  assert.equal(job.report.defaultAgentKey, "cutej");
  assert.equal(job.report.defaultAgentName, "小君");
  assert.ok(job.report.results.every((result) => result.agentKey === "cutej"));
  assert.ok(job.report.results.every((result) => result.reasoningEffort));
  assert.ok(platform.queryBodies.length > 0);
  assert.ok(platform.queryBodies.every((query) => query.hidden === false),
    "server audit should send hidden=false so chats appear in CuteJ history");
  assert.ok(fs.existsSync(job.report.reportFiles.json));
  assert.ok(fs.existsSync(job.report.reportFiles.csv));

  const history = await fetch(`${baseUrl}/api/history`);
  assert.equal(history.status, 200);
  const historyBody = await history.json();
  assert.equal(historyBody.reports.length, 1);
  assert.equal(historyBody.reports[0].summary.total, 10);
  assert.equal(historyBody.reports[0].status, "PASS");

  const persisted = await fetch(`${baseUrl}/api/history/${historyBody.reports[0].id}`);
  assert.equal(persisted.status, 200);
  const persistedBody = await persisted.json();
  assert.equal(persistedBody.report.summary.passed, 10);
  assert.equal(persistedBody.report.summary.models, 2);
  assert.equal(persistedBody.report.results.length, 10);
});

test("discovers all models as cards before auditing and reuses the catalog", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-discover-"));
  const platform = createFakePlatform();
  const platformPort = await listen(platform);
  const auditor = createModelAuditorServer({
    homeDir: root,
    configPath: path.join(root, "config.json"),
    reportRoot: path.join(root, "reports"),
    fetchImpl: fetch,
    appMetadata: {
      appName: "CuteJ",
      appVersion: "0.5.70",
      appPath: "/Applications/CuteJ.app"
    }
  });
  const port = await listen(auditor);
  t.after(() => {
    auditor.close();
    platform.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const discovered = await fetch(`${baseUrl}/api/discover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000
    })
  });
  assert.equal(discovered.status, 200);
  const discoveryBody = await discovered.json();
  assert.equal(discoveryBody.discovery.models.length, 2);
  assert.deepEqual(discoveryBody.discovery.models.map((model) => model.key), ["model-1", "model-2"]);
  assert.equal(discoveryBody.discovery.reasoningEfforts.length, 5);
  assert.deepEqual(
    discoveryBody.discovery.reasoningEfforts.map((effort) => effort.label),
    ["低", "中", "高", "超高", "最高"]
  );
  assert.ok(discoveryBody.discovery.models.every((model) => Array.isArray(model.supportedEfforts)));
  assert.equal(discoveryBody.discovery.defaultAgentKey, "cutej");

  const started = await fetch(`${baseUrl}/api/runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000
    })
  });
  const startedBody = await started.json();
  const jobId = startedBody.job.id;
  let job;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/runs/${jobId}`);
    job = (await response.json()).job;
    if (!["queued", "running"].includes(job.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(job.status, "completed");
  assert.equal(job.report.summary.models, 2);
  assert.equal(job.report.summary.total, 10);
  assert.equal(job.report.summary.passed, 10);

  const history = await fetch(`${baseUrl}/api/history`);
  const historyBody = await history.json();
  assert.equal(historyBody.reports.length, 1);
  assert.equal(historyBody.reports[0].summary.models, 2);
  assert.equal(historyBody.reports[0].summary.total, 10);
  assert.equal(historyBody.reports[0].status, "PASS");

  const historyDetail = await fetch(`${baseUrl}/api/history/${historyBody.reports[0].id}`);
  const historyDetailBody = await historyDetail.json();
  assert.equal(historyDetailBody.report.schemaVersion, 2);
  assert.equal(historyDetailBody.report.reasoningEfforts.length, 5);
  assert.equal(historyDetailBody.report.models.length, 2);
});

test("re-audits a single model on its card with five efforts while reusing the catalog", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-single-"));
  const platform = createFakePlatform({ queryDelayStepMs: 160 });
  const platformPort = await listen(platform);
  const auditor = createModelAuditorServer({
    homeDir: root,
    configPath: path.join(root, "config.json"),
    reportRoot: path.join(root, "reports"),
    fetchImpl: fetch,
    appMetadata: { appName: "CuteJ", appVersion: "0.5.70", appPath: "/Applications/CuteJ.app" }
  });
  const port = await listen(auditor);
  t.after(() => {
    auditor.close();
    platform.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const discovered = await fetch(`${baseUrl}/api/discover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000
    })
  });
  assert.equal(discovered.status, 200);
  const discoveryBody = await discovered.json();
  assert.equal(discoveryBody.discovery.models.length, 2);

  const started = await fetch(`${baseUrl}/api/runs/single`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000,
      modelKey: "model-1"
    })
  });
  assert.equal(started.status, 202);
  const startedBody = await started.json();
  const jobId = startedBody.job.id;
  assert.equal(startedBody.job.options.singleModelKey, "model-1");
  assert.equal(startedBody.job.options.models, 1);
  assert.equal(startedBody.job.options.total, 5);

  // 5 项并发，逐项延迟 160/320/480/640/800ms，完成窗口约 640ms；
  // 以 10ms 密集轮询采样 job.partialResults，确保能捕获中间增量状态。
  let sawPartial = false;
  let maxPartialSeen = 0;
  let job;
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/runs/${jobId}`);
    job = (await response.json()).job;
    if (job.partialResults.length > 0 && job.partialResults.length < 5) sawPartial = true;
    maxPartialSeen = Math.max(maxPartialSeen, job.partialResults.length);
    if (!["queued", "running"].includes(job.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(job.status, "completed");
  assert.ok(sawPartial, "partialResults should stream incrementally (saw at most " + maxPartialSeen + " of 5)");
  assert.equal(job.report.summary.models, 1);
  assert.equal(job.report.summary.total, 5);
  assert.equal(job.report.summary.passed, 5);
  assert.ok(job.report.results.every((result) => result.modelKey === "model-1"));
  assert.ok(job.report.results.every((result) => result.reasoningEffort));
  assert.match(job.report.reportFiles.json, /retest-model-1/u);

  const history = await fetch(`${baseUrl}/api/history`);
  const historyBody = await history.json();
  assert.equal(historyBody.reports.length, 1);
  assert.equal(historyBody.reports[0].summary.models, 1);
  assert.equal(historyBody.reports[0].summary.total, 5);
});

test("rejects single re-audit for an unknown model key", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-single-404-"));
  const platform = createFakePlatform();
  const platformPort = await listen(platform);
  const auditor = createModelAuditorServer({
    homeDir: root,
    configPath: path.join(root, "config.json"),
    reportRoot: path.join(root, "reports"),
    fetchImpl: fetch,
    appMetadata: { appName: "CuteJ", appVersion: "0.5.70", appPath: "/Applications/CuteJ.app" }
  });
  const port = await listen(auditor);
  t.after(() => {
    auditor.close();
    platform.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const response = await fetch(`${baseUrl}/api/runs/single`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000,
      modelKey: "no-such-model"
    })
  });
  assert.equal(response.status, 404);
  const body = await response.json();
  assert.match(body.error, /no-such-model/u);
});

test("blocks a second single re-audit for the same model while it is running", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-single-409-"));
  const platform = createFakePlatform({ queryDelayMs: 400 });
  const platformPort = await listen(platform);
  const auditor = createModelAuditorServer({
    homeDir: root,
    configPath: path.join(root, "config.json"),
    reportRoot: path.join(root, "reports"),
    fetchImpl: fetch,
    appMetadata: { appName: "CuteJ", appVersion: "0.5.70", appPath: "/Applications/CuteJ.app" }
  });
  const port = await listen(auditor);
  t.after(() => {
    auditor.close();
    platform.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const started = await fetch(`${baseUrl}/api/runs/single`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000,
      modelKey: "model-1"
    })
  });
  assert.equal(started.status, 202);
  const jobId = (await started.json()).job.id;

  // 同一个模型在 running 期间再次请求应返回 409
  const duplicate = await fetch(`${baseUrl}/api/runs/single`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      token: "test-token",
      timeoutMs: 10_000,
      modelKey: "model-1"
    })
  });
  assert.equal(duplicate.status, 409);

  let job;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/runs/${jobId}`);
    job = (await response.json()).job;
    if (!["queued", "running"].includes(job.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(job.status, "completed");
  assert.equal(job.report.summary.total, 5);
});

test("deletes history audit reports and rejects traversal", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-delete-"));
  const auditor = createModelAuditorServer({
    homeDir: root,
    configPath: path.join(root, "config.json"),
    reportRoot: path.join(root, "reports"),
    fetchImpl: fetch,
    appMetadata: {
      appName: "CuteJ",
      appVersion: "0.5.70",
      appPath: "/Applications/CuteJ.app"
    }
  });
  const port = await listen(auditor);
  t.after(() => {
    auditor.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const reportRoot = path.join(root, "reports");

  for (const id of ["report-1", "report-2"]) {
    const dir = path.join(reportRoot, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "report.json"),
      JSON.stringify({
        status: "PASS",
        appName: "CuteJ",
        appVersion: "0.5.70",
        startedAt: "2026-12-08T00:00:00.000Z",
        finishedAt: "2026-12-08T00:01:00.000Z",
        agentsScanned: 1,
        defaultAgentKey: "cutej",
        defaultAgentName: "小君",
        summary: { total: 2, models: 2, passed: 2, failed: 0, canceled: 0 },
        reportFiles: {}
      })
    );
  }

  const before = await (await fetch(`${baseUrl}/api/history`)).json();
  assert.equal(before.reports.length, 2);

  // 编码后的目录穿越（..%2F）必须被拒绝，且不删除任何报告
  const traversal = await rawHttpRequest(port, "/api/history/..%2Freport-1", "DELETE");
  assert.ok(traversal.status >= 400, `expected rejection, got ${traversal.status}`);
  assert.ok(fs.existsSync(path.join(reportRoot, "report-1")));
  assert.ok(fs.existsSync(path.join(reportRoot, "report-2")));

  // 删除一条记录
  const deleted = await fetch(`${baseUrl}/api/history/report-1`, { method: "DELETE" });
  assert.equal(deleted.status, 200);
  const deletedBody = await deleted.json();
  assert.equal(deletedBody.deleted, true);
  assert.equal(deletedBody.id, "report-1");
  assert.ok(!fs.existsSync(path.join(reportRoot, "report-1")));
  assert.ok(fs.existsSync(path.join(reportRoot, "report-2")));

  // 列表只剩一条
  const after = await (await fetch(`${baseUrl}/api/history`)).json();
  assert.equal(after.reports.length, 1);
  assert.equal(after.reports[0].id, "report-2");

  // 已删除的记录详情返回 404
  const detail = await fetch(`${baseUrl}/api/history/report-1`);
  assert.equal(detail.status, 404);

  // 删除不存在的记录返回 404
  const missing = await fetch(`${baseUrl}/api/history/nope`, { method: "DELETE" });
  assert.equal(missing.status, 404);

  // 删空后列表为空
  const second = await fetch(`${baseUrl}/api/history/report-2`, { method: "DELETE" });
  assert.equal(second.status, 200);
  const empty = await (await fetch(`${baseUrl}/api/history`)).json();
  assert.equal(empty.reports.length, 0);
});

test("derives the token from a custom CuteJ data directory (Windows) without a manual token", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-windows-"));
  const dataHome = path.join(root, "custom-cutej-data");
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
    deviceId: "device-win"
  }));
  fs.writeFileSync(path.join(configDir, "desktop-jwt-profile.json"), JSON.stringify({
    version: 1,
    kid: "win-key",
    issuer: "urn:zenmind:desktop-local",
    subject: "app",
    audience: "urn:zenmind:local-app",
    deviceId: "device-win"
  }));

  const platform = createFakePlatform({ acceptAnyToken: true });
  const platformPort = await listen(platform);
  const auditor = createModelAuditorServer({
    homeDir: root,
    configPath: path.join(root, "config.json"),
    reportRoot: path.join(root, "reports"),
    fetchImpl: fetch,
    appMetadata: {
      appName: "CuteJ",
      appVersion: "0.5.70",
      appPath: "/Applications/CuteJ.app"
    }
  });
  const port = await listen(auditor);
  t.after(() => {
    auditor.close();
    platform.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  // 只保存连接配置（含自定义 dataHome），不提供任何 token / token 文件
  const saved = await fetch(`${baseUrl}/api/config`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${platformPort}`,
      dataHome,
      tokenFile: "",
      timeoutMs: 10_000,
      agentKey: "cutej",
      maxConcurrency: 3,
      keepProbeChats: false
    })
  });
  assert.equal(saved.status, 200);
  const savedBody = await saved.json();
  assert.equal(savedBody.config.dataHome, dataHome);
  assert.equal(savedBody.config.maxConcurrency, 3);
  assert.equal(savedBody.config.keepProbeChats, false);
  assert.equal(savedBody.config.tokenAvailable, true);
  assert.equal(savedBody.config.tokenSource, "desktop-local");

  // 不带临时 token 也能发现全部模型（从自定义数据目录派生 token）
  const discovered = await fetch(`${baseUrl}/api/discover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ platformUrl: `http://127.0.0.1:${platformPort}` })
  });
  assert.equal(discovered.status, 200);
  const discoveredBody = await discovered.json();
  assert.equal(discoveredBody.discovery.tokenSource, "desktop-local");
  assert.equal(discoveredBody.discovery.models.length, 2);
});

test("picks a directory through the system picker endpoint", async (t) => {
  const auditor = createModelAuditorServer({
    homeDir: path.join(os.tmpdir(), `auditor-pick-${Date.now()}`),
    pickDirectoryImpl: async ({ startPath }) => ({
      ok: true,
      path: startPath ? `C:\\Users\\demo\\AppData\\Roaming\\CuteJ` : "C:\\Users\\demo\\AppData\\Roaming\\CuteJ"
    })
  });
  const port = await listen(auditor);
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => auditor.close());

  const picked = await fetch(`${baseUrl}/api/pick-directory`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ startPath: "" })
  });
  assert.equal(picked.status, 200);
  const pickedBody = await picked.json();
  assert.equal(pickedBody.ok, true);
  assert.equal(pickedBody.path, "C:\\Users\\demo\\AppData\\Roaming\\CuteJ");
  assert.equal(pickedBody.canceled, false);
});

test("reports a canceled directory picker", async (t) => {
  const auditor = createModelAuditorServer({
    homeDir: path.join(os.tmpdir(), `auditor-pick-cancel-${Date.now()}`),
    pickDirectoryImpl: async () => ({ ok: false, canceled: true })
  });
  const port = await listen(auditor);
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => auditor.close());

  const canceled = await fetch(`${baseUrl}/api/pick-directory`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ startPath: "" })
  });
  assert.equal(canceled.status, 200);
  const body = await canceled.json();
  assert.equal(body.ok, false);
  assert.equal(body.canceled, true);
});

test("lists directories through the in-page directory browser endpoint", async (t) => {
  const homeDir = path.join(os.tmpdir(), `auditor-fslist-${Date.now()}`);
  const sub = path.join(homeDir, "CuteJ");
  fs.mkdirSync(sub, { recursive: true });
  fs.mkdirSync(path.join(homeDir, "other"), { recursive: true });
  const auditor = createModelAuditorServer({ homeDir });
  const port = await listen(auditor);
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => auditor.close());

  const res = await fetch(`${baseUrl}/api/fs/list?path=${encodeURIComponent(homeDir)}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.cwd, homeDir);
  assert.equal(body.parent, path.dirname(homeDir));
  const names = body.entries.map((entry) => entry.name);
  assert.ok(names.includes("CuteJ"), `expected CuteJ in ${names.join(",")}`);
  assert.ok(names.includes("other"), `expected other in ${names.join(",")}`);
  const cutej = body.entries.find((entry) => entry.name === "CuteJ");
  assert.equal(cutej.isDir, true);
  assert.equal(cutej.path, sub);
});

test("falls back to the parent directory when the requested folder is missing", async (t) => {
  const homeDir = path.join(os.tmpdir(), `auditor-fslist-fallback-${Date.now()}`);
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(path.join(homeDir, "keep"), { recursive: true });
  const auditor = createModelAuditorServer({ homeDir });
  const port = await listen(auditor);
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => auditor.close());

  const missing = path.join(homeDir, "no-such-folder");
  const res = await fetch(`${baseUrl}/api/fs/list?path=${encodeURIComponent(missing)}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.cwd, homeDir, "should have fallen back to the existing parent");
  assert.equal(body.fellBack, true);
  assert.ok(body.entries.some((entry) => entry.name === "keep"));
});

test("discovers models from Windows-style wrapped platform responses and reports structured warnings on failure", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "model-chain-windows-"));
  const wrappedPlatform = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/api/agents") {
      sendJson(res, {
        code: 0,
        msg: "success",
        data: {
          agents: [
            { agentKey: "w-agent", agentName: "Windows Agent", mode: "GENERAL" },
            { key: "cutej", name: "小君", mode: "GENERAL" }
          ]
        }
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/model-options") {
      sendJson(res, {
        code: 0,
        msg: "success",
        data: {
          modelList: [
            { id: "w-model-1", title: "Windows Model 1", provider: "provider" },
            { modelId: "w-model-2", name: "Windows Model 2", provider: "provider" }
          ]
        }
      });
      return;
    }
    sendJson(res, { error: "not found" }, 404);
  });
  const emptyPlatform = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/api/agents") {
      sendJson(res, { code: 0, msg: "success", data: { weird: true } });
      return;
    }
    sendJson(res, { error: "not found" }, 404);
  });
  const getServer = async (platform) => {
    const platformPort = await listen(platform);
    const auditor = createModelAuditorServer({
      homeDir: root,
      configPath: path.join(root, "config.json"),
      reportRoot: path.join(root, "reports"),
      fetchImpl: fetch,
      appMetadata: { appName: "CuteJ", appVersion: "0.5.70", appPath: "/Applications/CuteJ.app" }
    });
    const port = await listen(auditor);
    return { auditor, port, platformPort };
  };
  const wrapped = await getServer(wrappedPlatform);
  t.after(() => {
    wrapped.auditor.close();
    wrappedPlatform.close();
  });
  const wrappedBase = `http://127.0.0.1:${wrapped.port}`;

  const discovered = await fetch(`${wrappedBase}/api/discover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${wrapped.platformPort}`,
      token: "test-token",
      timeoutMs: 10_000
    })
  });
  assert.equal(discovered.status, 200);
  const discoveryBody = await discovered.json();
  assert.equal(discoveryBody.discovery.models.length, 2);
  assert.deepEqual(discoveryBody.discovery.models.map((model) => model.key), ["w-model-1", "w-model-2"]);
  assert.equal(discoveryBody.agentWarnings.length, 0);

  const empty = await getServer(emptyPlatform);
  const emptyBase = `http://127.0.0.1:${empty.port}`;
  const failed = await fetch(`${emptyBase}/api/discover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platformUrl: `http://127.0.0.1:${empty.platformPort}`,
      token: "test-token",
      timeoutMs: 10_000
    })
  });
  assert.equal(failed.status, 200);
  const failedBody = await failed.json();
  assert.equal(failedBody.discovery, null);
  assert.match(failedBody.error, /未发现可用模型/u);
  assert.match(failedBody.error, /智能体列表为空/u);
  assert.ok(Array.isArray(failedBody.agentWarnings) && failedBody.agentWarnings.length > 0);
  assert.equal(failedBody.diagnostics.agentList.shape, "object[weird]");
  assert.ok(failedBody.platformUrl, "failure response should echo the platform URL");
  assert.equal(failedBody.platformUrl, `http://127.0.0.1:${empty.platformPort}`);
  assert.equal(failedBody.agentWarnings[0].agentKey, "", "platform-level warnings use an empty agentKey");
  assert.match(failedBody.agentWarnings[0].message, /智能体列表为空/u);
  empty.auditor.close();
  emptyPlatform.close();
});
