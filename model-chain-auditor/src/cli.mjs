import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_AGENT_KEY,
  DEFAULT_PLATFORM_URL,
  DEFAULT_TIMEOUT_MS,
  runFullAudit
} from "./model-auditor.mjs";
import { detectCutejAppMetadata } from "./server.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const options = {
    platformUrl: DEFAULT_PLATFORM_URL,
    tokenFile: "",
    token: "",
    agentKey: DEFAULT_AGENT_KEY,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    json: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--agent-key" && argv[index + 1]) {
      options.agentKey = argv[++index];
    } else if (arg.startsWith("--agent-key=")) {
      options.agentKey = arg.slice("--agent-key=".length);
    } else if (arg === "--platform-url" && argv[index + 1]) {
      options.platformUrl = argv[++index];
    } else if (arg.startsWith("--platform-url=")) {
      options.platformUrl = arg.slice("--platform-url=".length);
    } else if (arg === "--token-file" && argv[index + 1]) {
      options.tokenFile = argv[++index];
    } else if (arg.startsWith("--token-file=")) {
      options.tokenFile = arg.slice("--token-file=".length);
    } else if (arg === "--token" && argv[index + 1]) {
      options.token = argv[++index];
    } else if (arg.startsWith("--token=")) {
      options.token = arg.slice("--token=".length);
    } else if (arg === "--timeout-ms" && argv[index + 1]) {
      options.timeoutMs = Number(argv[++index]);
    } else if (arg.startsWith("--timeout-ms=")) {
      options.timeoutMs = Number(arg.slice("--timeout-ms=".length));
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const appMetadata = detectCutejAppMetadata({}, os.homedir());
  const report = await runFullAudit({
    ...options,
    appName: appMetadata.appName,
    appVersion: appMetadata.appVersion,
    appPath: appMetadata.appPath,
    reportRoot: path.join(projectRoot, "output", "model-audits"),
    onProgress(progress) {
      if (!options.json) process.stdout.write(`${progress.percent}% ${progress.message}\n`);
    }
  });
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`Status: ${report.status}\n`);
  process.stdout.write(`Default agent: ${report.defaultAgentName || report.defaultAgentKey} (${report.defaultAgentKey})\n`);
  process.stdout.write(`Summary: ${report.summary.passed} passed / ${report.summary.failed} failed / ${report.summary.canceled} canceled\n`);
  process.stdout.write(`JSON: ${report.reportFiles.json}\n`);
  process.stdout.write(`Markdown: ${report.reportFiles.markdown}\n`);
  process.stdout.write(`CSV: ${report.reportFiles.csv}\n`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
