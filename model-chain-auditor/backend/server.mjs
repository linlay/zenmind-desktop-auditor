import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pickDirectory } from "./pick-directory.mjs";
import {
  AUDIT_MESSAGE,
  DEFAULT_AGENT_KEY,
  PlatformRequestError,
  discoverAllTargets,
  loadConfig,
  normalizeConfig,
  resolveToken,
  runFullAudit,
  saveConfig
} from "./model-auditor.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 前端根目录与 webapp.json 的 frontend.root 一致；静态文件全部平铺在 frontend/ 下。
const PUBLIC_ROOT = path.join(PROJECT_ROOT, "frontend");
// 工程资源目录（图标等），通过 /assets/ 路由暴露。
const ASSETS_ROOT = path.join(PROJECT_ROOT, "assets");
// 独立运行（npm start）时的历史报告目录；作为 WebApp 运行时改用 WEBAPP_DATA_DIR。
const LEGACY_REPORT_ROOT = path.join(PROJECT_ROOT, "output", "model-audits");
const REPORT_ROOT = LEGACY_REPORT_ROOT;
const CONFIG_PATH = path.join(os.homedir(), ".cutej-model-auditor", "config.json");
const DEFAULT_PORT = 4327;
const MAX_REQUEST_BYTES = 64 * 1024;

export function resolveReportRoot(options = {}) {
  if (options.reportRoot) return path.resolve(options.reportRoot);
  const dataDir = String(options.dataDir ?? process.env.WEBAPP_DATA_DIR ?? "").trim();
  if (!dataDir) return LEGACY_REPORT_ROOT;
  return path.resolve(dataDir, "model-audits");
}

// 首次以 WebApp 方式运行时，把独立运行时期的历史报告复制到数据目录，避免历史记录丢失。
export function migrateLegacyReports(targetRoot) {
  const target = path.resolve(targetRoot);
  if (target === LEGACY_REPORT_ROOT) return { migrated: false, copied: 0 };
  if (!fs.existsSync(LEGACY_REPORT_ROOT)) return { migrated: false, copied: 0 };
  let existing = [];
  try {
    existing = fs.readdirSync(target, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(target, entry.name, "report.json")));
  } catch {
    existing = [];
  }
  if (existing.length > 0) return { migrated: false, copied: 0 };
  let copied = 0;
  for (const entry of fs.readdirSync(LEGACY_REPORT_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[0-9A-Za-z._-]+$/u.test(entry.name)) continue;
    if (!fs.existsSync(path.join(LEGACY_REPORT_ROOT, entry.name, "report.json"))) continue;
    fs.cpSync(path.join(LEGACY_REPORT_ROOT, entry.name), path.join(target, entry.name), { recursive: true });
    copied += 1;
  }
  return { migrated: copied > 0, copied };
}

function readDataRootVersion(homeDir) {
  try {
    return fs.readFileSync(path.join(homeDir, ".cutej", "VERSION"), "utf8")
      .trim()
      .replace(/^v/iu, "");
  } catch {
    return "";
  }
}

export function detectCutejAppMetadata(options = {}, homeDir = os.homedir()) {
  const configuredAppPath = String(options.appPath || process.env.CUTEJ_APP_PATH || "").trim();
  if (process.platform === "darwin") {
    const appPath = configuredAppPath || "/Applications/CuteJ.app";
    const infoPlist = path.join(appPath, "Contents", "Info.plist");
    const result = spawnSync("/usr/bin/plutil", [
      "-extract",
      "CFBundleShortVersionString",
      "raw",
      "-o",
      "-",
      infoPlist
    ], { encoding: "utf8", timeout: 10_000 });
    const version = result.status === 0 ? result.stdout.trim() : "";
    if (version) {
      return {
        appName: path.basename(appPath, ".app") || "CuteJ",
        appVersion: version,
        appPath
      };
    }
  }
  if (process.platform === "win32" && configuredAppPath && fs.existsSync(configuredAppPath)) {
    const escaped = configuredAppPath.replace(/'/gu, "''");
    const result = spawnSync("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `(Get-Item -LiteralPath '${escaped}').VersionInfo.ProductVersion`
    ], { encoding: "utf8", timeout: 10_000 });
    const version = result.status === 0 ? result.stdout.trim() : "";
    if (version) {
      return {
        appName: path.basename(configuredAppPath, path.extname(configuredAppPath)) || "CuteJ",
        appVersion: version,
        appPath: configuredAppPath
      };
    }
  }
  const fallbackVersion = String(process.env.CUTEJ_APP_VERSION || "").trim().replace(/^v/iu, "") ||
    readDataRootVersion(homeDir);
  return {
    appName: "CuteJ",
    appVersion: fallbackVersion,
    appPath: configuredAppPath
  };
}

// 列出目录（供前端目录浏览器弹窗使用）。返回当前目录、上一级、磁盘列表与子目录。
// Windows 上 path 为空时返回磁盘选择层（roots）；macOS/Linux 上为空时默认回到用户主目录。
function listDirectories(requestPath = "", homeDir) {
  const raw = String(requestPath || "").trim();
  const isWin = process.platform === "win32";
  const roots = [];
  if (isWin) {
    for (let letter = 65; letter <= 90; letter += 1) {
      const root = `${String.fromCharCode(letter)}:\\`;
      try {
        if (fs.existsSync(root)) roots.push(root);
      } catch {
        // 跳过无法访问的盘符
      }
    }
  }

  let target = raw ? path.resolve(raw) : "";
  if (!target && !isWin) target = homeDir;
  if (!target && isWin) {
    return { ok: true, cwd: "", parent: "", roots, entries: [], error: "" };
  }

  const parentDir = path.dirname(target);
  const parent = parentDir === target ? "" : parentDir;
  const entries = [];
  let firstError = "";
  try {
    const dirents = fs.readdirSync(target, { withFileTypes: true });
    for (const dirent of dirents) {
      if (!dirent.isDirectory()) continue;
      const name = dirent.name;
      // posix 下隐藏点目录，减少噪音（CuteJ 数据目录一般不在点目录里）
      if (!isWin && name.startsWith(".")) continue;
      const full = path.join(target, name);
      let hidden = false;
      try {
        hidden = name.startsWith(".") || Boolean(fs.lstatSync(full).isSymbolicLink());
      } catch {
        hidden = true;
      }
      entries.push({ name, path: full, isDir: true, hidden });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  } catch (errorObj) {
    firstError = errorObj instanceof Error ? errorObj.message : String(errorObj);
  }
  if (firstError && parent) {
    // 请求的目录不存在或不可访问时，回退到上一级，避免前端弹窗卡死
    try {
      const dirents = fs.readdirSync(parent, { withFileTypes: true });
      const fallback = [];
      for (const dirent of dirents) {
        if (!dirent.isDirectory()) continue;
        const name = dirent.name;
        if (!isWin && name.startsWith(".")) continue;
        fallback.push({ name, path: path.join(parent, name), isDir: true, hidden: false });
      }
      fallback.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
      return { ok: true, cwd: parent, parent: path.dirname(parent) === parent ? "" : path.dirname(parent), roots, entries: fallback, error: firstError, fellBack: true };
    } catch {
      // 上一级也无法访问，保留原始错误
    }
  }
  return { ok: !firstError, cwd: target, parent, roots, entries, error: firstError };
}

function json(res, statusCode, payload) {
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function text(res, statusCode, body, contentType = "text/plain; charset=utf-8") {
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        reject(new Error("Request body is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJsonBody(req) {
  const raw = await readRequestBody(req);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
}

function publicJob(job) {
  return {
    id: job.id,
    status: job.status,
    phase: job.phase,
    message: job.message,
    percent: job.percent,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    options: job.options,
    events: job.events,
    partialResults: job.partialResults,
    report: job.report,
    error: job.error
  };
}

export function createModelAuditorServer(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const configPath = path.resolve(options.configPath || path.join(homeDir, ".cutej-model-auditor", "config.json"));
  const reportRoot = resolveReportRoot(options);
  const fetchImpl = options.fetchImpl || fetch;
  const pickDirectoryImpl = options.pickDirectoryImpl || pickDirectory;
  const jobs = new Map();
  let activeJobId = "";
  let config = loadConfig(configPath, homeDir);
  // 最近一次 /api/discover 的模型目录；审计优先复用它，避免重复扫描。
  let catalog = null;

  function catalogFor(connection) {
    if (!catalog || catalog.platformUrl !== connection.platformUrl) return null;
    return catalog;
  }
  const fixedAppMetadata = options.appMetadata || null;

  function appMetadata() {
    return fixedAppMetadata || detectCutejAppMetadata(options, homeDir);
  }

  function withAppMetadata(report) {
    const current = appMetadata();
    return {
      ...report,
      appName: report.appName || current.appName,
      appVersion: report.appVersion || current.appVersion,
      appPath: report.appPath || current.appPath
    };
  }

  function publicConfig() {
    const token = resolveToken({
      tokenFile: config.tokenFile,
      homeDir,
      dataHome: config.dataHome
    });
    return {
      ...config,
      platform: process.platform,
      tokenAvailable: Boolean(token.token),
      tokenSource: token.source,
      tokenIssue: token.tokenIssue || "",
      tokenFileAvailable: Boolean(token.tokenFile && fs.existsSync(token.tokenFile))
    };
  }

  function connectionFrom(input = {}) {
    return normalizeConfig({
      platformUrl: input.platformUrl ?? config.platformUrl,
      tokenFile: input.tokenFile ?? config.tokenFile,
      timeoutMs: input.timeoutMs ?? config.timeoutMs,
      agentKey: input.agentKey ?? config.agentKey,
      dataHome: input.dataHome ?? config.dataHome,
      auditChatsVisible: input.auditChatsVisible ?? config.auditChatsVisible,
      maxConcurrency: input.maxConcurrency ?? config.maxConcurrency,
      keepProbeChats: input.keepProbeChats ?? config.keepProbeChats
    }, homeDir);
  }

  function assertNoActiveJob() {
    if (!activeJobId) return;
    const active = jobs.get(activeJobId);
    if (!active || !["queued", "running"].includes(active.status)) return;
    const error = new Error("另一项全量模型审计正在运行。");
    error.statusCode = 409;
    throw error;
  }

  // 把 discoverAllTargets 的完整目录转换成可复用的内存 catalog（含前端卡片模型列表）。
  function buildCatalog(connection, discovery) {
    return {
      platformUrl: connection.platformUrl,
      ...discovery,
      models: discovery.targets.map((target) => ({
        key: target.model.key,
        name: target.model.name || target.model.key,
        provider: target.model.provider || "",
        icon: target.model.icon || "",
        agentKey: target.agentKey,
        agentName: target.agentName,
        supportedEfforts: target.supportedEfforts || []
      })),
      defaultAgentKey: discovery.preferredAgentKey,
      defaultAgentName: discovery.preferredAgentName
    };
  }

  function targetToModel(target) {
    return {
      key: target.model.key,
      name: target.model.name || target.model.key,
      provider: target.model.provider || "",
      icon: target.model.icon || "",
      agentKey: target.agentKey,
      agentName: target.agentName,
      supportedEfforts: target.supportedEfforts || []
    };
  }

  function findRunningSingleForModel(modelKey) {
    for (const job of jobs.values()) {
      if (
        job.options?.singleModelKey === modelKey &&
        ["queued", "running"].includes(job.status)
      ) return job;
    }
    return null;
  }

  function findCatalogTarget(discovery, modelKey) {
    const key = String(modelKey || "").trim();
    if (!key || !discovery) return null;
    return (discovery.targets || []).find(
      (target) => target.model.key === key || target.model.name === key
    ) || null;
  }

  function listHistory() {
    if (!fs.existsSync(reportRoot)) return [];
    const reports = [];
    for (const entry of fs.readdirSync(reportRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[0-9A-Za-z._-]+$/u.test(entry.name)) continue;
      const reportPath = path.join(reportRoot, entry.name, "report.json");
      try {
        const report = withAppMetadata(JSON.parse(fs.readFileSync(reportPath, "utf8")));
        reports.push({
          id: entry.name,
          status: String(report.status || "FAIL"),
          appName: String(report.appName || "CuteJ"),
          appVersion: String(report.appVersion || ""),
          startedAt: String(report.startedAt || ""),
          finishedAt: String(report.finishedAt || ""),
          agentsScanned: Number(report.agentsScanned) || 0,
          defaultAgentKey: String(report.defaultAgentKey || DEFAULT_AGENT_KEY),
          defaultAgentName: String(report.defaultAgentName || ""),
          summary: {
            total: Number(report.summary?.total) || 0,
            models: Number(report.summary?.models) || 0,
            passed: Number(report.summary?.passed) || 0,
            failed: Number(report.summary?.failed) || 0,
            canceled: Number(report.summary?.canceled) || 0
          },
          reportFiles: report.reportFiles || {}
        });
      } catch {
        // Ignore incomplete or unrelated report directories.
      }
    }
    return reports.sort((left, right) =>
      String(right.finishedAt || right.startedAt).localeCompare(
        String(left.finishedAt || left.startedAt)
      ));
  }

  function readHistoryReport(id) {
    if (!/^[0-9A-Za-z._-]+$/u.test(id)) return null;
    const reportDir = path.resolve(reportRoot, id);
    if (path.dirname(reportDir) !== reportRoot) return null;
    const reportPath = path.join(reportDir, "report.json");
    try {
      return withAppMetadata(JSON.parse(fs.readFileSync(reportPath, "utf8")));
    } catch {
      return null;
    }
  }

  function deleteHistoryReport(id) {
    if (!/^[0-9A-Za-z._-]+$/u.test(id)) return false;
    const reportDir = path.resolve(reportRoot, id);
    if (path.dirname(reportDir) !== reportRoot) return false;
    const reportPath = path.join(reportDir, "report.json");
    if (!fs.existsSync(reportPath)) return false;
    fs.rmSync(reportDir, { recursive: true, force: true });
    return true;
  }

  async function startJob(input) {
    assertNoActiveJob();
    const connection = connectionFrom(input);
    const currentAppMetadata = appMetadata();
    const token = resolveToken({
      token: input.token,
      tokenFile: connection.tokenFile,
      homeDir,
      dataHome: connection.dataHome
    });
    if (!token.token) {
      const error = new Error("Platform Token is unavailable. Configure a token file or enter a temporary token.");
      error.statusCode = 401;
      throw error;
    }
    const job = makeJob(input, connection, token, currentAppMetadata, {
      message: "等待开始全量模型审计",
      models: catalogFor(connection)?.models.length || 0
    });
    jobs.set(job.id, job);
    activeJobId = job.id;
    void executeJob(job, connection, token.token);
    return job;
  }

  function makeJob(input, connection, token, currentAppMetadata, extra = {}) {
    return {
      id: randomUUID(),
      status: "queued",
      phase: "queued",
      message: String(extra.message || "等待开始模型审计"),
      percent: 0,
      createdAt: new Date().toISOString(),
      startedAt: "",
      finishedAt: "",
      options: {
        platformUrl: connection.platformUrl,
        timeoutMs: connection.timeoutMs,
        agentKey: connection.agentKey,
        message: String(input.message || AUDIT_MESSAGE),
        tokenSource: token.source,
        appName: currentAppMetadata.appName,
        appVersion: currentAppMetadata.appVersion,
        appPath: currentAppMetadata.appPath,
        models: Number(extra.models) || 0,
        ...(extra.singleModelKey ? { singleModelKey: extra.singleModelKey } : {}),
        ...(extra.total ? { total: extra.total } : {})
      },
      events: [],
      partialResults: [],
      report: null,
      error: "",
      abortController: new AbortController()
    };
  }

  async function startSingleJob(input) {
    // 单模型重测不占用全量审计的互斥位，可随时并在全量审计进行时手动重测。
    const connection = connectionFrom(input);
    const token = resolveToken({
      token: input.token,
      tokenFile: connection.tokenFile,
      homeDir,
      dataHome: connection.dataHome
    });
    if (!token.token) {
      const error = new Error("Platform Token is unavailable. Configure a token file or enter a temporary token.");
      error.statusCode = 401;
      throw error;
    }
    const modelKey = String(input.modelKey || "").trim();
    if (!modelKey) {
      const error = new Error("modelKey is required.");
      error.statusCode = 400;
      throw error;
    }
    const running = findRunningSingleForModel(modelKey);
    if (running) {
      const error = new Error("该模型正在重测中，请先等待当前重测完成。");
      error.statusCode = 409;
      throw error;
    }
    let discovery = catalogFor(connection);
    let target = findCatalogTarget(discovery, modelKey);
    if (!target) {
      discovery = await discoverAllTargets({
        platformUrl: connection.platformUrl,
        token: token.token,
        tokenFile: connection.tokenFile,
        timeoutMs: connection.timeoutMs,
        preferredAgentKey: connection.agentKey || DEFAULT_AGENT_KEY,
        homeDir,
        fetchImpl
      });
      catalog = buildCatalog(connection, discovery);
      target = findCatalogTarget(discovery, modelKey);
    }
    if (!target) {
      const error = new Error(`模型 "${modelKey}" 未在已发现的模型目录中找到。`);
      error.statusCode = 404;
      throw error;
    }
    const currentAppMetadata = appMetadata();
    const singleCatalog = {
      ...discovery,
      targets: [target],
      models: [targetToModel(target)]
    };
    const job = makeJob(input, connection, token, currentAppMetadata, {
      message: `等待重测模型 ${target.model.name || modelKey}`,
      models: 1,
      total: discovery.reasoningEfforts?.length || 5,
      singleModelKey: modelKey
    });
    jobs.set(job.id, job);
    void executeJob(job, connection, token.token, { discovery: singleCatalog });
    return job;
  }

  async function executeJob(job, connection, token, overrides = {}) {
    job.status = "running";
    job.phase = "discovering";
    job.message = job.options.singleModelKey ? "正在重测该模型" : "正在发现全部模型";
    job.startedAt = new Date().toISOString();
    try {
      const report = await runFullAudit({
        platformUrl: connection.platformUrl,
        token,
        tokenFile: connection.tokenFile,
        timeoutMs: connection.timeoutMs,
        agentKey: connection.agentKey || DEFAULT_AGENT_KEY,
        message: job.options.message,
        appName: job.options.appName,
        appVersion: job.options.appVersion,
        appPath: job.options.appPath,
        signal: job.abortController.signal,
        reportRoot,
        homeDir,
        fetchImpl,
        reportSuffix: job.options.singleModelKey ? `-retest-${job.options.singleModelKey}` : undefined,
        auditChatsVisible: connection.auditChatsVisible,
        maxConcurrency: connection.maxConcurrency,
        keepProbeChats: connection.keepProbeChats,
        discovery: overrides.discovery ?? catalogFor(connection),
        onProgress(progress) {
          job.phase = progress.phase;
          job.message = progress.message;
          job.percent = progress.percent;
          if (progress.total) job.options.total = progress.total;
          if (progress.models) job.options.models = progress.models;
          if (progress.agentsScanned) job.options.agentsScanned = progress.agentsScanned;
          if (progress.result) job.partialResults.push(progress.result);
          job.events.push({
            ...progress,
            at: new Date().toISOString()
          });
          if (job.events.length > 100) {
            job.events.splice(0, job.events.length - 100);
          }
        }
      });
      job.report = report;
      job.percent = 100;
      job.status = report.status === "PASS"
        ? "completed"
        : report.status === "CANCELED"
          ? "blocked"
          : "failed";
      job.phase = job.status;
      job.message = report.status === "PASS"
        ? `全部完成：${report.summary.passed}/${report.summary.total} 个模型通过`
        : `审计结束：${report.summary.failed} 个失败，${report.summary.canceled} 个取消`;
    } catch (error) {
      const canceled = job.abortController.signal.aborted || error?.name === "AbortError";
      job.status = canceled ? "blocked" : "failed";
      job.phase = canceled ? "blocked" : "failed";
      job.percent = 100;
      job.error = canceled ? "模型审计已取消。" : error instanceof Error ? error.message : String(error);
      job.message = job.error;
    } finally {
      job.finishedAt = new Date().toISOString();
      delete job.abortController;
      if (activeJobId === job.id) activeJobId = "";
    }
  }

  const server = http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    try {
      if (req.method === "GET" && requestUrl.pathname === "/api/health") {
        json(res, 200, { ok: true });
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/api/config") {
        json(res, 200, { config: publicConfig() });
        return;
      }
      if (req.method === "PUT" && requestUrl.pathname === "/api/config") {
        const body = await readJsonBody(req);
        config = saveConfig(configPath, {
          platformUrl: body.platformUrl,
          tokenFile: body.tokenFile,
          timeoutMs: body.timeoutMs,
          agentKey: body.agentKey,
          dataHome: body.dataHome,
          auditChatsVisible: body.auditChatsVisible,
          maxConcurrency: body.maxConcurrency,
          keepProbeChats: body.keepProbeChats
        }, homeDir);
        catalog = null;
        json(res, 200, { config: publicConfig() });
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/api/runs") {
        json(res, 200, {
          activeJobId,
          jobs: [...jobs.values()]
            .map(publicJob)
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        });
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/api/discover") {
        const body = await readJsonBody(req);
        const connection = connectionFrom(body);
        const token = resolveToken({
          token: body.token,
          tokenFile: connection.tokenFile,
          homeDir,
          dataHome: connection.dataHome
        });
        if (!token.token) {
          const detail = token.tokenIssue ? ` ${token.tokenIssue}` : " 请填写 CuteJ 数据目录（Windows 必填）、Token 文件或临时 Token。";
          const error = new TypeError(`Platform Token is unavailable.${detail}`);
          error.statusCode = 401;
          throw error;
        }
        let discovery;
        try {
          discovery = await discoverAllTargets({
            platformUrl: connection.platformUrl,
            token: token.token,
            tokenFile: connection.tokenFile,
            timeoutMs: connection.timeoutMs,
            preferredAgentKey: connection.agentKey || DEFAULT_AGENT_KEY,
            homeDir,
            fetchImpl
          });
        } catch (error) {
          // 未发现模型：带上 agentWarnings/诊断信息返回，前端据此展示具体原因。
          const message = error instanceof Error ? error.message : String(error);
          const warnings = error?.warnings?.length
            ? error.warnings
            : [{ agentKey: "platform", agentName: "", message }];
          json(res, 200, {
            discovery: null,
            error: message,
            agentWarnings: warnings,
            diagnostics: error?.diagnostics || null,
            tokenSource: token.source,
            platformUrl: connection.platformUrl
          });
          return;
        }
        catalog = buildCatalog(connection, discovery);
        json(res, 200, {
          discovery: {
            ...catalog,
            tokenSource: token.source
          },
          agentWarnings: discovery.agentWarnings || [],
          diagnostics: discovery.diagnostics || null,
          platformUrl: connection.platformUrl
        });
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/api/fs/list") {
        const list = listDirectories(String(requestUrl.searchParams.get("path") || ""), homeDir);
        json(res, 200, list);
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/api/pick-directory") {
        const body = await readJsonBody(req);
        const result = await pickDirectoryImpl({ startPath: String(body.startPath || "") });
        json(res, 200, { ok: result.ok, path: result.path || "", canceled: Boolean(result.canceled), error: result.error || "" });
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/api/runs") {
        const body = await readJsonBody(req);
        const job = await startJob(body);
        json(res, 202, { job: publicJob(job) });
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/api/runs/single") {
        const body = await readJsonBody(req);
        const job = await startSingleJob(body);
        json(res, 202, { job: publicJob(job) });
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/api/history") {
        json(res, 200, { reports: listHistory() });
        return;
      }
      const historyMatch = requestUrl.pathname.match(/^\/api\/history\/([0-9A-Za-z._-]+)$/u);
      if (req.method === "GET" && historyMatch) {
        const report = readHistoryReport(historyMatch[1]);
        if (!report) {
          json(res, 404, { error: "Audit report not found." });
          return;
        }
        json(res, 200, { report });
        return;
      }
      if (req.method === "DELETE" && historyMatch) {
        if (!deleteHistoryReport(historyMatch[1])) {
          json(res, 404, { error: "Audit report not found." });
          return;
        }
        json(res, 200, { deleted: true, id: historyMatch[1] });
        return;
      }
      const runMatch = requestUrl.pathname.match(/^\/api\/runs\/([0-9a-f-]+)$/u);
      if (req.method === "GET" && runMatch) {
        const job = jobs.get(runMatch[1]);
        if (!job) {
          json(res, 404, { error: "Audit run not found." });
          return;
        }
        json(res, 200, { job: publicJob(job) });
        return;
      }
      const cancelMatch = requestUrl.pathname.match(/^\/api\/runs\/([0-9a-f-]+)\/cancel$/u);
      if (req.method === "POST" && cancelMatch) {
        const job = jobs.get(cancelMatch[1]);
        if (!job) {
          json(res, 404, { error: "Audit run not found." });
          return;
        }
        job.abortController?.abort();
        json(res, 202, { canceled: true, job: publicJob(job) });
        return;
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        json(res, 405, { error: "Method not allowed." });
        return;
      }
      const requestedPath = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
      const decodedPath = decodeURIComponent(requestedPath);
      // 工程级 assets/ 通过 /assets/ 单独暴露（图标等静态资源）；其余静态文件全部来自 frontend/。
      const assetsPrefix = "/assets/";
      const useAssets = decodedPath.startsWith(assetsPrefix);
      const staticRoot = useAssets ? ASSETS_ROOT : PUBLIC_ROOT;
      const relativePath = useAssets ? `./${decodedPath.slice(assetsPrefix.length)}` : `.${decodedPath}`;
      const filePath = path.resolve(staticRoot, relativePath);
      if (!filePath.startsWith(`${staticRoot}${path.sep}`)) {
        text(res, 403, "Forbidden.");
        return;
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        text(res, 404, "Not found.");
        return;
      }
      const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        // 前端按 ES Module 拆分，必须用 JS MIME，否则浏览器会拒绝执行模块脚本。
        ".mjs": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml"
      };
      text(res, 200, fs.readFileSync(filePath, "utf8"), types[path.extname(filePath)] || "application/octet-stream");
    } catch (error) {
      const statusCode = Number(error.statusCode)
        || (error instanceof PlatformRequestError && Number(error.status) >= 400
          ? Number(error.status)
          : error.message.includes("too large")
            ? 413
            : 502);
      json(res, statusCode, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  // 宿主终止进程前调用，取消仍在进行的审计任务，避免临时会话悬空。
  server.abortRunningJobs = () => {
    for (const job of jobs.values()) job.abortController?.abort();
  };
  return server;
}

function parseArgs(argv) {
  const options = { port: DEFAULT_PORT, open: true };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--no-open") {
      options.open = false;
    } else if (arg.startsWith("--port=")) {
      options.port = Number(arg.slice("--port=".length));
    } else if (arg === "--port" && argv[index + 1]) {
      options.port = Number(argv[++index]);
    }
  }
  if (!Number.isInteger(options.port) || options.port <= 0 || options.port > 65_535) {
    throw new Error("Port must be an integer from 1 to 65535.");
  }
  return options;
}

function openBrowser(url) {
  const [command, args] = process.platform === "darwin"
    ? ["open", [url]]
    : process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : ["xdg-open", [url]];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.unref();
}

function listenOnce(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

async function listenWithFallback(server, initialPort, host = "127.0.0.1") {
  let port = initialPort;
  for (let attempt = 0; attempt < 20; attempt += 1, port += 1) {
    try {
      await listenOnce(server, port, host);
      return port;
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(`No available port starting at ${initialPort}.`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const reportRoot = resolveReportRoot();
  const migration = migrateLegacyReports(reportRoot);
  if (migration.migrated) {
    process.stdout.write(`Copied ${migration.copied} earlier audit reports to ${reportRoot}\n`);
  }
  const server = createModelAuditorServer();
  // WebApp 宿主注入 HOST / PORT：必须原样监听该端口，不回退、不自动打开浏览器。
  const envPort = Number(process.env.PORT);
  const managed = Number.isInteger(envPort) && envPort > 0 && envPort <= 65_535;
  const host = String(process.env.HOST || "").trim() || "127.0.0.1";
  const port = managed
    ? (await listenOnce(server, envPort, host), envPort)
    : await listenWithFallback(server, options.port, host);
  const url = `http://${host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host}:${port}/`;
  process.stdout.write(`Model Chain Auditor: ${url}\n`);
  process.stdout.write("Press Ctrl+C to stop.\n");
  if (options.open && !managed) openBrowser(url);
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.abortRunningJobs?.();
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), 2500).unref();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
