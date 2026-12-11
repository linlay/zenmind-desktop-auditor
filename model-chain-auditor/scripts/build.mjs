#!/usr/bin/env node
// 一条命令打出可安装的 WebApp 安装包：npm run build
// 产物：build/<key>-<version>.zip，ZIP 顶层目录固定为 webapp.json 里的 id。
// 只收运行需要的文件；node_modules / build / output / test 永远不进包。
import { readFile, readdir, mkdir, cp, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_DIR = path.join(ROOT, "build");
const STAGE_ROOT = path.join(BUILD_DIR, "stage");
const FORBIDDEN = /(^|\/)(node_modules|\.git|build|releases|output|test|test-output|coverage)(\/|$)/u;
const SKIP_NAMES = new Set([".DS_Store", ".git", "node_modules", "Thumbs.db"]);
// 随包附带的工程目录：前端根目录、后端目录之外的可选资源。
const OPTIONAL_DIRS = ["assets", "docs"];

function fail(message) {
  throw new Error(message);
}

async function readManifest() {
  const manifestPath = path.join(ROOT, "webapp.json");
  if (!existsSync(manifestPath)) fail("缺少 webapp.json，无法打包。");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.schemaVersion !== 2) fail(`webapp.json 的 schemaVersion 必须是 2，当前是 ${manifest.schemaVersion}。`);
  if (!/^webapp-[a-f0-9]{16}$/u.test(manifest.id || "")) fail(`webapp.json 的 id 必须是 webapp- 加 16 位小写十六进制，当前是 ${manifest.id}。`);
  if (!/^[a-z][a-z0-9-]{2,63}$/u.test(manifest.key || "")) fail(`webapp.json 的 key 不合法：${manifest.key}。`);
  if (!/^\d+\.\d+\.\d+/u.test(manifest.version || "")) fail(`webapp.json 的 version 必须是语义版本，当前是 ${manifest.version}。`);
  if (!manifest.frontend?.root || !manifest.frontend?.index) fail("webapp.json 缺少 frontend.root 或 frontend.index。");
  if (manifest.backend && !manifest.backend.command?.entry) fail("webapp.json 声明了 backend 但没有 backend.command.entry。");
  return manifest;
}

async function collectFiles(manifest) {
  const files = new Map();
  const add = (absolute, relative) => {
    if (!files.has(relative)) files.set(relative, absolute);
  };

  add(path.join(ROOT, "webapp.json"), "webapp.json");
  // package.json 里的 "type": "module" 决定 .mjs 之外的解析方式，运行时要带上。
  if (existsSync(path.join(ROOT, "package.json"))) {
    const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
    if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
      fail("package.json 声明了 dependencies：本脚本不会打包 node_modules，请先内联依赖或改成无依赖实现。");
    }
    add(path.join(ROOT, "package.json"), "package.json");
  }

  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (SKIP_NAMES.has(entry.name)) continue;
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(ROOT, absolute).split(path.sep).join("/");
      if (FORBIDDEN.test(relative)) continue;
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) add(absolute, relative);
    }
  }

  const targets = new Set([manifest.frontend.root]);
  if (manifest.backend?.command?.entry) targets.add(path.dirname(manifest.backend.command.entry));
  for (const optional of OPTIONAL_DIRS) {
    if (existsSync(path.join(ROOT, optional))) targets.add(optional);
  }
  for (const relative of targets) {
    const directory = path.join(ROOT, relative);
    if (!existsSync(directory)) fail(`清单声明的目录不存在：${relative}`);
    await walk(directory);
  }

  const required = ["webapp.json", path.posix.join(manifest.frontend.root.split(path.sep).join("/"), manifest.frontend.index)];
  if (manifest.backend?.command?.entry) required.push(manifest.backend.command.entry.split(path.sep).join("/"));
  for (const item of required) {
    if (!files.has(item)) fail(`打包清单缺少必需文件：${item}`);
  }

  return files;
}

async function stage(files, id) {
  await rm(STAGE_ROOT, { recursive: true, force: true });
  const packageDir = path.join(STAGE_ROOT, id);
  await mkdir(packageDir, { recursive: true });
  for (const [relative, absolute] of files) {
    const destination = path.join(packageDir, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(absolute, destination);
  }
  return packageDir;
}

function zipDirectory(cwd, entry, outputPath) {
  if (process.platform === "win32") {
    execFileSync("powershell", ["-NoProfile", "-Command",
      `Compress-Archive -Path '${entry}' -DestinationPath '${outputPath}' -Force`], { cwd, stdio: "inherit" });
    return;
  }
  execFileSync("zip", ["-r", "-X", "-q", outputPath, entry], { cwd, stdio: "inherit" });
}

function listEntries(archivePath) {
  try {
    return execFileSync("unzip", ["-Z1", archivePath], { encoding: "utf8" })
      .split("\n").map((line) => line.trim()).filter(Boolean);
  } catch {
    return null;
  }
}

function verify(archivePath, manifest, required) {
  const entries = listEntries(archivePath);
  if (!entries) return { checked: false, reason: "本机没有 unzip，跳过归档内容复验" };
  const prefix = manifest.id + "/";
  for (const item of required) {
    if (!entries.includes(prefix + item)) fail(`归档里缺少 ${prefix}${item}`);
  }
  const illegal = entries.find((entry) => FORBIDDEN.test(entry.replace(prefix, "")));
  if (illegal) fail(`归档里出现了不该有的路径：${illegal}`);
  const junk = entries.find((entry) => entry.endsWith("/.DS_Store"));
  if (junk) fail(`归档里出现了系统文件：${junk}`);
  return { checked: true, entries: entries.length };
}

async function main() {
  const manifest = await readManifest();
  const files = await collectFiles(manifest);
  await stage(files, manifest.id);
  await mkdir(BUILD_DIR, { recursive: true });
  const archivePath = path.join(BUILD_DIR, `${manifest.key}-${manifest.version}.zip`);
  const replaced = existsSync(archivePath);
  await rm(archivePath, { force: true });
  zipDirectory(STAGE_ROOT, manifest.id, archivePath);

  const required = ["webapp.json", path.posix.join(manifest.frontend.root.split(path.sep).join("/"), manifest.frontend.index)];
  if (manifest.backend?.command?.entry) required.push(manifest.backend.command.entry.split(path.sep).join("/"));
  const check = verify(archivePath, manifest, required);

  const bytes = await readFile(archivePath);
  const size = (await stat(archivePath)).size;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const info = {
    id: manifest.id,
    key: manifest.key,
    version: manifest.version,
    label: manifest.label,
    archivePath: path.relative(ROOT, archivePath).split(path.sep).join("/"),
    files: files.size,
    bytes: size,
    sha256,
    archiveCheck: check,
    packagedAt: new Date().toISOString()
  };
  await writeFile(path.join(BUILD_DIR, "build-info.json"), JSON.stringify(info, null, 2) + "\n");
  // 成功即清掉中间目录，失败时保留现场
  await rm(STAGE_ROOT, { recursive: true, force: true });

  console.log(JSON.stringify({
    ok: true,
    ...info,
    replaced,
    next: `webapp.install { "archivePath": "${archivePath}" }`
  }, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(`打包失败：${error.message}`);
  console.error(`中间产物保留在 ${STAGE_ROOT}，便于排查后重跑 npm run build。`);
  process.exitCode = 1;
}