import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const desktop = process.env.CLI_LAB_DESKTOP;
const cliDir = process.env.CLI_LAB_CLI_DIR;
const id = 'webapp-673df94e2b8c1a05';
const agent = 'lab-assistant';
const executor = 'lab-executor';
const longReply = '窗前的光静悄悄地落在地板上。'.repeat(38) + '\n\n正文末尾。';
const file = (name, text, field) => ({ name, base64: Buffer.from(text).toString('base64'), field });

async function removeFixture(root) {
  // Platform deliberately makes projected agent revisions read-only.
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) await chmod(path.join(entry.parentPath, entry.name), 0o700);
  }
  await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
}

test('imports the ZIP and runs the real CLI with only a local model fixture', {
  skip: (!desktop || !cliDir) && 'Set CLI_LAB_DESKTOP and CLI_LAB_CLI_DIR to run native integration.',
  timeout: 70_000
}, async t => {
  const require = createRequire(path.join(desktop, 'package.json'));
  const load = module => require(path.join(desktop, 'dist-electron/main/modules', module));
  const { WebappRuntime } = load('webs/webapps/runtime.js');
  const { WebappManager } = load('webs/webapps/manager.js');
  const { WebappWindowManager } = load('webs/webapps/window-manager.js');
  const { installWebsiteAppArchiveFromPath } = load('marketplace/website-app-market.js');
  const { getDesktopWebappDataRoot, getDesktopWebappStateRoot } = require(path.join(
    desktop, 'dist-electron/main/infrastructure/filesystem/user-paths.js'
  ));
  const home = await mkdtemp(path.join(os.tmpdir(), 'agent CLI 导入 '));
  const app = { getPath: name => path.join(home, name), getAppPath: () => desktop };
  const ports = {
    getDesktopDeviceId: () => 'cli-lab-fixture',
    getConfiguredDesktopActionBridgePort: () => 54321,
    readInstalledRecords: () => [],
    readTunnelHubSettings: () => ({ enabled: false }),
    getTunnelHubRuntimeStatus: () => null,
    readTunnelHubRegistrationBearerToken: () => ''
  };
  const runtime = new WebappRuntime(ports);
  const windowManager = new WebappWindowManager(ports, runtime);
  const manager = new WebappManager(ports, runtime, windowManager);
  const webs = { webappRuntime: runtime, webappWindowManager: windowManager, webappManager: manager };
  const modelRequests = [];
  let held;
  const model = http.createServer(async (req, res) => {
    const request = await new Response(req).json();
    modelRequests.push(request);
    const texts = request.messages.map(message => JSON.stringify(message.content ?? ''));
    const last = texts.at(-1);
    if (last.includes('Hold this Run')) { held?.(); return; }
    if (last.includes('500 字测试（流式）')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (content, finish_reason) => 'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason }] }) + '\n\n';
      res.write(frame(longReply.slice(0, 56), null));
      const timer = setTimeout(() => res.end(frame(longReply.slice(56), 'stop') + 'data: [DONE]\n\n'), 2000);
      res.once('close', () => clearTimeout(timer));
      return;
    }
    let answer = 'fixture answer';
    let call;
    if (last.includes('Remember')) answer = 'stored';
    if (last.includes('Recall')) answer = texts.slice(0, -1).some(text => text.includes('cli-lab-marker')) ? 'cli-lab-marker' : 'history missing';
    if (last.includes('500 字测试')) answer = longReply;
    if (last.includes('Submit the fixture result')) {
      if (!last.includes('请用 result_submit')) assert.match(last, /@chat\/(before|after)\.txt/u);
      call = ['result_submit', { status: 'success', output: { ok: true } }];
    } else if (last.includes('无法开具发票归为 billing')) {
      assert.match(texts.join('\n'), /ZM-2048/u);
      call = ['result_submit', { status: 'success', output: { category: 'billing', priority: 'low', needsHuman: false } }];
    } else if (last.includes('Ask a question')) {
      call = ['ask_user_question', { mode: 'question', questions: [{
        question: 'Choose', type: 'select', options: [{ label: 'A', description: 'first' }]
      }] }];
    }
    const delta = call ? { tool_calls: [{ index: 0, id: 'fixture-call', type: 'function',
      function: { name: call[0], arguments: JSON.stringify(call[1]) } }] } : { content: answer };
    const frame = { choices: [{ delta, finish_reason: call ? 'tool_calls' : 'stop' }] };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n');
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  t.after(async () => {
    await runtime.stopAll(app);
    model.closeAllConnections();
    await new Promise(resolve => model.close(resolve));
    await removeFixture(home);
  });

  const { version } = JSON.parse(await readFile(new URL('../webapp.json', import.meta.url), 'utf8'));
  const archive = fileURLToPath(new URL('../build/agent-cli-lab-' + version + '.zip', import.meta.url));
  const install = file => installWebsiteAppArchiveFromPath(app, file, { webs, recordInstallation: false });
  if (process.env.CLI_LAB_PREVIOUS_ZIP) {
    assert.equal((await install(process.env.CLI_LAB_PREVIOUS_ZIP)).ok, true);
    const data = getDesktopWebappDataRoot(app, id);
    await mkdir(path.join(data,'platform-cli/registries/providers'), { recursive: true });
    await mkdir(path.join(data,'platform-cli/registries/models'), { recursive: true });
    await writeFile(path.join(data,'platform-cli/registries/providers/lab-provider.yml'), 'key: lab-provider\nbaseUrl: https://api.openai.com\n');
    await writeFile(path.join(data,'platform-cli/registries/models/lab-default.yml'), 'key: lab-default\nprovider: lab-provider\nmodelId: gpt-4.1-mini\nprotocol: OPENAI\n');
    await mkdir(path.join(data,'platform-cli/agents/lab-assistant'), { recursive: true });
    await writeFile(path.join(data,'platform-cli/agents/lab-assistant/agent.yml'),
      'key: lab-assistant\nname: Lab 助手\nmode: GENERAL\nmodelConfig:\n  modelKey: lab-default\ntoolConfig:\n  tools: [result_submit, ask_user_question]\n');
    await writeFile(path.join(data,'retained.txt'), 'preserve');
    assert.equal((await install(archive)).ok, true);
    assert.ok((await readdir(data)).includes('retained.txt'));
  } else {
    assert.equal((await install(archive)).ok, true);
  }
  const setup = async () => {
    const inheritedPath = process.env.PATH;
    let started;
    try {
      process.env.PATH = [cliDir, inheritedPath].filter(Boolean).join(path.delimiter);
      started = await runtime.start(app, id);
    } finally {
      if (inheritedPath === undefined) delete process.env.PATH;
      else process.env.PATH = inheritedPath;
    }
    assert.equal(started.ok, true, started.message);
    const origin = new URL(started.state.webUrl).origin;
    assert.match(await (await fetch(origin)).text(), /Agent CLI Lab/u);
    const post = (route, input) => fetch(new URL('/api/cli/' + route, origin), {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Agent-CLI-Lab': '1' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(18_000)
    });
    const read = async response => {
      const lines = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
      return { ...lines.at(-1), status: response.status, invocation: lines.find(line => line.type === 'start')?.invocation,
        events: lines.filter(line => line.type === 'event').map(line => JSON.parse(line.jsonl)),
        liveStdout: lines.slice(0, -1).filter(line => line.type === 'stdout').map(line => line.text).join('') };
    };
    const api = (route, args = {}) => fetch(new URL(route, origin), {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Agent-CLI-Lab': '1' },
      body: JSON.stringify(args)
    });
    return { origin, post, api, read, call: async input => read(await post('run', { id: randomUUID(), ...input })) };
  };

  const { origin, post, api, read, call } = await setup();
  assert.deepEqual(await (await fetch(new URL('/api/info', origin))).json(), { version });
  const data = path.join(getDesktopWebappDataRoot(app, id), 'platform-cli');
  const seeded = await call({ operation: 'list' });
  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  assert.ok(seeded.result.some(value => value.key === agent), JSON.stringify(seeded));
  const config = await (await api('/api/provider/read')).json();
  assert.equal(config.configured, false);
  assert.equal(config.modelId, 'deepseek-v4.1-flash');
  assert.equal(config.runtimeDir, data);
  const configBody = { baseUrl: 'http://127.0.0.1:' + model.address().port, protocol: 'OPENAI', modelId: 'fixture-model', apiKey: 'fixture-only' };
  const saved = await api('/api/provider/save', configBody);
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal((await saved.json()).configured, true);
  assert.equal((await api('/api/provider/save', { ...configBody, baseUrl: 'https://example.invalid', apiKey: '' })).status, 400);
  assert.ok(!(await (await api('/api/provider/read')).text()).includes('fixture-only'));
  const listed = await call({ operation: 'list' });
  assert.equal(listed.ok, true, JSON.stringify(listed));
  assert.ok(listed.result.some(value => value.key === agent));
  const detail = await call({ operation: 'show', agentKey: agent });
  assert.equal(detail.ok, true, JSON.stringify(detail));
  assert.equal(detail.result.canExecute, false);
  const executionAgent = await call({ operation: 'show', agentKey: executor });
  assert.equal(executionAgent.result.canExecute, true);
  const query = { operation: 'query', agentKey: agent };
  const first = await call({ ...query, message: 'Remember cli-lab-marker', skills: [],
    files: [file('合同 初稿.txt', 'first'), file('合同 修订.txt', 'second')] });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.result.content, 'stored');
  assert.equal(first.invocation.stdin, 'Remember cli-lab-marker');
  assert.equal(first.invocation.program, process.platform === 'win32' ? 'agent-platform.exe' : 'agent-platform');
  assert.equal(first.invocation.argv[0], 'query');
  assert.ok(first.invocation.argv.includes('none'));
  assert.ok(first.invocation.argv.includes('<Lab 数据目录>'));
  assert.ok(first.invocation.argv.includes('jsonl'));
  assert.match(first.rawStdout, /"type":"content\.(delta|snapshot)"/u);
  assert.match(JSON.stringify(modelRequests.at(-1)), /合同 初稿\.txt.*合同 修订\.txt/u);
  const next = await call({ ...query, message: 'Recall the marker', chatId: first.identity.chatId });
  assert.equal(next.ok, true, JSON.stringify(next));
  assert.equal(next.result.content, 'cli-lab-marker');
  assert.equal(first.identity.chatId, next.identity.chatId);
  assert.notEqual(first.identity.runId, next.identity.runId);
  assert.equal((await call({ ...query, message: 'foreign chat', chatId: randomUUID() })).status, 403);
  assert.equal((await call({ ...query, agentKey: 'other', message: 'foreign agent', chatId: first.identity.chatId })).status, 403);
  const long = await call({ ...query, message: '500 字测试' });
  assert.equal(long.ok, true, JSON.stringify(long));
  assert.ok([...long.result.content].length > 500);
  assert.equal(long.result.content, longReply);

  const observed = await call({ ...query, operation: 'observe', message: 'Observe' });
  assert.equal(observed.ok, true, JSON.stringify(observed));
  assert.ok(observed.events.some(event => event.type === 'run.complete'));
  assert.match(observed.rawStdout, /"type":"run.complete"/u);
  assert.notEqual(observed.identity.chatId, first.identity.chatId);
  const awaiting = await call({ ...query, message: 'Ask a question' });
  assert.equal(awaiting.exitCode, 4, JSON.stringify(awaiting));
  assert.equal(awaiting.failure, 'awaiting');
  assert.ok(awaiting.identity.awaitingId);
  assert.equal(awaiting.awaiting.awaitingId, awaiting.identity.awaitingId);
  assert.equal(awaiting.awaiting.mode, 'question');
  assert.equal(awaiting.awaiting.questions[0].question, 'Choose');
  assert.equal(awaiting.awaiting.questions[0].options[0].label, 'A');
  const executed = await call({ operation: 'execute', agentKey: executor, message: 'Submit the fixture result. fixture-only',
    input: { a: { $file: 'before' }, b: { $file: 'after' } },
    schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    files: [file('before.txt', 'A', 'before'), file('after.txt', 'B', 'after')] });
  assert.equal(executed.ok, true, JSON.stringify(executed));
  assert.deepEqual(executed.result.output, { ok: true });
  assert.ok(executed.invocation.argv.includes('--message=Submit the fixture result. <redacted>'));
  assert.ok(executed.invocation.argv.some(arg => arg.startsWith('before=<临时目录>') && arg.endsWith('before.txt')));
  assert.deepEqual(JSON.parse(executed.invocation.inputJson), { a: { $file: 'before' }, b: { $file: 'after' } });
  assert.deepEqual(JSON.parse(executed.invocation.schemaJson).required, ['ok']);
  assert.deepEqual(JSON.parse(executed.rawStdout), executed.result);
  assert.match(JSON.stringify(modelRequests.find(request => JSON.stringify(request).includes('@chat/before.txt'))), /@chat\/after\.txt/u);

  const entered = new Promise(resolve => { held = resolve; });
  const jobId = randomUUID();
  const running = await post('run', { ...query, id: jobId, message: 'Hold this Run' });
  await entered;
  assert.equal((await call({ operation: 'list' })).failure, 'cli_busy');
  assert.equal((await post('cancel', { id: jobId })).status, 200);
  const cancelled = await read(running);
  assert.equal(cancelled.failure, 'cancelled');
  assert.equal((await call({ operation: 'list' })).ok, true, 'cancel must release the runtime lock');
  assert.deepEqual(await readdir(path.join(getDesktopWebappStateRoot(app, id), 'agent-cli-tmp')), []);
  const diagnosticList = await (await api('/api/cli/cases')).json();
  assert.ok(diagnosticList.cases.length >= 30);
  const successes = ['version', 'help', 'query-help', 'execute-help', 'catalog-help', 'model-list', 'skill-list', 'connector-list',
    'agent-list', 'agent-show', 'health', 'catalog-remote', 'catalog-profile', 'webapp-check', 'webapp-pack', 'webapp-unpack', 'deploy-tools',
    'migrate-preview', 'migrate-apply', 'query-text', 'execute-output', 'query-fixture', 'execute-fixture', 'query-sse', 'execute-sse', 'desktop-jwt'];
  const results = new Map();
  for (const item of diagnosticList.cases) {
    const result = await call({ operation: 'diagnostic', caseId: item.id, agentKey: item.id === 'execute-output' ? executor : agent });
    assert.ok(Number.isInteger(result.exitCode), JSON.stringify({ item, result }));
    assert.ok(!JSON.stringify(result).includes('fixture-only'), item.id);
    results.set(item.id, result);
  }
  for (const key of successes) assert.equal(results.get(key).ok, true, JSON.stringify({ key, value: results.get(key) }));
  for (const key of ['connector-import', 'connector-login', 'resource-sync']) assert.equal(results.get(key).ok, false, key);
  t.diagnostic(`真实 CLI 返回 ${results.size} 个用例的退出码，其中 ${[...results.values()].filter(result => result.ok).length} 个退出码为 0`);
  assert.match(results.get('version').stdout, /\d+\.\d+\.\d+/u);
  assert.equal(JSON.parse(results.get('query-fixture').stdout).content, 'Lab fixture OK');
  assert.deepEqual(JSON.parse(results.get('execute-fixture').stdout).output, { ok: true });
  for (const key of ['query-sse', 'execute-sse']) {
    const { sseCheck, invocation, rawStdout, liveStdout } = results.get(key);
    assert.ok(invocation.argv.includes('--stream'));
    assert.equal(sseCheck.ok, true, JSON.stringify(sseCheck));
    assert.equal(liveStdout, rawStdout);
    assert.match(liveStdout, /"type":"content\.delta".*"delta":"Lab SSE first chunk"/u);
    assert.match(liveStdout, /"type":"run\.complete"/u);
    assert.match(liveStdout, /data: \[DONE\]\n\n$/u);
    if (key === 'execute-sse') assert.match(liveStdout, /event: execute\.result\ndata: .*"output":\{"ok":true\}/u);
  }
  if (process.env.CLI_LAB_ELECTRON) {
    const browser = fileURLToPath(new URL('./ui-smoke.cjs', import.meta.url));
    await promisify(execFile)(process.env.CLI_LAB_ELECTRON, [browser, origin, process.env.CLI_LAB_UI_CAPTURE || '-'], {
      timeout: 30_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '', CLI_LAB_BROWSER_PROFILE: path.join(home, 'ui-profile') }, windowsHide: true
    });
  }
  assert.equal((await runtime.stop(app, id)).ok, true);
});
