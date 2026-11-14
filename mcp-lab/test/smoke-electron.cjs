const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const http = require('node:http');
const assert = require('node:assert/strict'); const { pathToFileURL } = require('node:url');
const root = process.env.MCP_LAB_PROJECT, desktop = process.env.MCP_LAB_DESKTOP;
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-lab-smoke-'));
app.setPath('userData', path.join(output, 'electron-profile')); app.on('window-all-closed', () => {});
let win, gateway, backend, bridge, mode = 'success', closed = 0;
const calls = [], checks = [], fixtureErrors = [];
const pause = ms => new Promise(r => setTimeout(r, ms));
const js = value => win.webContents.executeJavaScript(value, true);
async function until(fn, name) { const end = Date.now() + 8000; while (Date.now() < end) { if (await fn()) return; await pause(25); } throw Error('Timed out: ' + name); }
const click = id => js(`document.getElementById(${JSON.stringify(id)}).click()`);
const state = () => js('document.getElementById("state").dataset.state');
const fill = (id, value) => js(`{const e=document.getElementById(${JSON.stringify(id)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));}`);
const listen = server => new Promise(r => server.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + server.address().port)));
const check = name => { checks.push(name); console.log('PASS ' + name); };
const watchdog = setTimeout(() => { console.error('Smoke watchdog expired'); app.exit(1); }, 60000);
app.whenReady().then(async () => {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'build/bundle.json')));
  const bundle = path.resolve(root, 'build', index.packagePath), manifest = JSON.parse(fs.readFileSync(path.join(bundle, 'webapp.json')));
  assert.equal(require(path.join(desktop, 'dist-electron/main/modules/webs/webapps/bridge-module.js')).WEBAPP_BRIDGE_MODULE_SOURCE, fs.readFileSync(path.join(bundle, 'backend/bridge.mjs'), 'utf8'));
  const { createMcpLabServer } = await import(pathToFileURL(path.join(bundle, 'backend/server.mjs')));
  bridge = http.createServer(async (req, res) => {
    try {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const value = JSON.parse(Buffer.concat(chunks)); const channel = req.headers.authorization === 'Bearer synthetic-backend' ? 'backend' : 'page';
      assert.ok(['Bearer synthetic-page', 'Bearer synthetic-backend'].includes(req.headers.authorization));
      assert.equal(req.url, channel === 'backend' ? '/webapps/actions/call' : '/webapps/pages/actions/call');
      assert.equal(value.action, 'mcp.invoke'); assert.equal(value.args.url, 'https://example.test/mcp'); assert.equal(value.args.toolName, 'search'); assert.deepEqual(value.args.arguments, { query: 'fixture' }); assert.equal(value.args.auth, 'sso');
      assert.equal(Object.hasOwn(value.args, 'signal'), false); calls.push({ channel, ...value });
      if (mode === 'hold') { res.on('close', () => { closed++; }); return; }
      const fail = mode === 'unknown';
      res.writeHead(fail ? 400 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fail ? { ok: false, error: { code: 'mcp_outcome_unknown', message: 'fixture disconnected' } } : { ok: true, result: { mcp: { content: [{ type: 'text', text: '<img src=x onerror="window.unsafe=true">\nMCP fixture response' }], structuredContent: { matches: 2 }, isError: mode === 'business' } } }));
    } catch (error) { fixtureErrors.push(error.stack); res.writeHead(400); res.end(JSON.stringify({ ok: false, error: { code: 'fixture_failed' } })); }
  });
  const bridgeOrigin = await listen(bridge);
  backend = createMcpLabServer({ env: { HOST: '127.0.0.1', DESKTOP_ACTION_BRIDGE_URL: bridgeOrigin + '/webapps', DESKTOP_ACTION_BRIDGE_TOKEN: 'synthetic-backend' } });
  const backendOrigin = await listen(backend);
  const paths = require(path.join(desktop, 'dist-electron/main/infrastructure/filesystem/user-paths.js'));
  paths.getDesktopWebappStateRoot = (_, id) => path.join(output, 'state', id);
  paths.getDesktopWebappsDataRoot = () => path.dirname(bundle);
  paths.getDesktopWebappDataRoot = (_, id) => path.join(output, 'data', id);
  paths.getDesktopWebsConfigRoot = () => path.join(output, 'config');
  gateway = await require(path.join(desktop, 'dist-electron/main/modules/webs/webapps/gateway.js')).startWebappGateway({ app, item: { ...manifest, allowLanAccess: false }, webappDir: bundle, backendUrl: backendOrigin, pageActionToken: 'synthetic-page', integrationPorts: { getConfiguredDesktopActionBridgePort: () => bridge.address().port } });
  win = new BrowserWindow({ show: false, width: 1440, height: 1100, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, partition: 'mcp-lab-smoke' } });
  await win.loadURL(gateway.webUrl); await until(() => js('document.body.dataset.ready==="true"'), 'host ready');
  assert.equal(await js('document.getElementById("send").disabled'), false); assert.equal(calls.length, 0);
  await click('send'); assert.equal(calls.length, 0); assert.match(await js('document.getElementById("input-error").textContent'), /地址/);
  await fill('url', 'https://example.test/mcp'); await fill('tool', 'search'); await fill('arguments', '{bad'); await click('send'); assert.equal(calls.length, 0);
  await fill('arguments', '{"query":"fixture"}'); await click('format'); await click('send'); await until(async () => await state() === 'passed', 'page result');
  assert.equal(calls.length, 1); assert.equal(calls[0].channel, 'page');
  assert.equal(await js('document.querySelectorAll("#result-content img").length'), 0); assert.equal(await js('window.unsafe===true'), false);
  assert.match(await js('document.getElementById("result-content").textContent'), /MCP fixture response/);
  await click('raw-tab'); assert.match(await js('document.getElementById("raw").textContent'), /structuredContent/); await click('result-tab');
  check('page sends one native MCP request, invalid JSON is local and untrusted content remains text');
  mode = 'business'; await click('send'); await until(async () => await state() === 'business-failed', 'business failure');
  mode = 'unknown'; await click('send'); await until(async () => await state() === 'unknown', 'unknown result'); assert.equal(calls.length, 3);
  assert.match(await js('document.getElementById("result-content").textContent'), /没有自动重试/);
  check('business failures and unknown outcomes remain distinct with no replay');
  for (const channel of ['page', 'backend']) {
    await fill('channel', channel); assert.equal(await js('document.getElementById("url").value'), 'https://example.test/mcp');
    mode = 'success'; const before = calls.length; await click('send'); await until(async () => await state() === 'passed', channel + ' call');
    assert.equal(calls.length, before + 1); assert.equal(calls.at(-1).channel, channel);
    mode = 'hold'; const beforeClosed = closed; await click('send'); await until(() => calls.length === before + 2, channel + ' pending'); await click('cancel');
    await until(async () => await state() === 'cancelled', channel + ' cancellation'); await until(() => closed > beforeClosed, channel + ' upstream disconnected'); assert.equal(calls.length, before + 2);
  }
  check('both channels preserve request parameters and cancel exactly one upstream invocation');
  mode = 'success'; await click('send'); await until(async () => await state() === 'passed', 'screenshot result');
  for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light']]) {
    win.setContentSize(width, 1200); require('electron').nativeTheme.themeSource = theme; await pause(120);
    assert.equal(await js('document.documentElement.scrollWidth<=window.innerWidth'), true, 'horizontal overflow');
    await js('window.scrollTo(0,0)'); fs.writeFileSync(path.join(output, `mcp-lab-${width}-${theme}.png`), (await win.webContents.capturePage()).toPNG());
  }
  check('light, dark and mobile layouts render without horizontal overflow');
  assert.deepEqual(fixtureErrors, []);
  fs.writeFileSync(path.join(output, 'smoke.json'), JSON.stringify({ checks, calls, output }, null, 2)); console.log('Smoke evidence: ' + output);
}).then(async () => { await cleanup(); app.exit(0); }).catch(async error => { console.error(error); console.error('Smoke evidence: ' + output); console.error(fixtureErrors); await cleanup(); app.exit(1); });
async function cleanup() { clearTimeout(watchdog); win?.destroy(); await gateway?.close(); await backend?.closeLab(); if (bridge) { bridge.closeAllConnections(); await new Promise(r => bridge.close(r)); } }
