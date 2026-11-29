import assert from 'node:assert/strict';
import test from 'node:test';
import { cliEnvironment, platformLayout } from '../backend/platform.mjs';
import { runCli, validate } from '../backend/runner.mjs';

test('validates cross-platform file names and Execute part names', () => {
  const request = { id: 'job', operation: 'execute', agentKey: 'root:remote', message: '-file must stay data', schema: { type: 'object' } };
  const file = { name: '素材 初稿.txt', field: 'before', base64: 'YWJj' };
  assert.equal(validate({ ...request, files: [file] }).files[0].data.toString(), 'abc');
  assert.throws(() => validate({ ...request, files: [{ ...file, name: 'CON.txt' }] }), { code: 'invalid_file_name' });
  assert.throws(() => validate({ ...request, files: [file, { ...file, name: 'b.txt' }] }), { code: 'invalid_file_field' });
  assert.throws(() => validate({ ...request, files: [{ ...file, name: '../file' }] }), { code: 'invalid_file_name' });
  assert.throws(() => validate({ ...request, chatId: 'unowned-chat' }), { code: 'invalid_chat' });
});

test('accepts attachments up to the byte limit', () => {
  const request = { id: 'job', operation: 'query', agentKey: 'fixture', message: 'test' };
  const file = { name: 'fixture.txt', base64: Buffer.alloc(10 * 1024 * 1024).toString('base64') };
  assert.equal(validate({ ...request, files: [file] }).files[0].data.length, 10 * 1024 * 1024);
});

test('selects macOS and Windows program layouts and drops inherited service credentials', () => {
  assert.equal(platformLayout('darwin', {}, '/Users/test').appData, '/Users/test/Library/Application Support');
  const windows = platformLayout('win32', { APPDATA: 'C:\\Custom Root' }, 'C:\\Users\\test');
  assert.equal(windows.appData, 'C:\\Custom Root');
  assert.equal(windows.name, 'agent-platform.exe');
  assert.throws(() => platformLayout('linux', {}, '/home/test'), { code: 'platform_unsupported' });
  assert.deepEqual(cliEnvironment({ HOME: '/test', Ap_Cli_Url: 'http://127.0.0.1:1', AP_CLI_TOKEN: 'fixture',
    DESKTOP_ACTION_BRIDGE_TOKEN: 'fixture', AP_RUNTIME_DIR: '/elsewhere' }), { HOME: '/test' });
});

test('shows failure to locate a compatible CLI before attempting to spawn', async () => {
  const input = validate({ id: 'job', operation: 'list' });
  const result = await runCli(input, {
    env: {}, signal: new AbortController().signal,
    async resolveCli() { throw Object.assign(Error('old binary'), { code: 'cli_upgrade_required' }); },
    emit() { assert.fail('CLI must not start without a compatible binary'); }
  });
  assert.equal(result.failure, 'cli_upgrade_required');
  assert.equal(result.exitCode, null);
});

test('resolves the current Desktop brand install through the manifest', { skip: process.platform !== 'darwin' }, async t => {
  const { mkdir, mkdtemp, realpath, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { default: path } = await import('node:path');
  const { createCliResolver } = await import('../backend/platform.mjs');
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'cli-discovery-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const manifestPath = path.join(home, 'webapp.json');
  await writeFile(manifestPath, JSON.stringify({ appConfig: { platformPrograms: { CuteJ: 'CuteJ', ZenMind: 'ZenMind' } } }));
  const service = path.join(home, 'Library', 'Application Support', 'CuteJ', 'services', 'agent-platform');
  for (const version of ['v0.5.9', 'v0.5.71', 'v0.5.71-rc.1']) {
    const program = path.join(service, version);
    await mkdir(path.join(program, 'backend'), { recursive: true });
    await writeFile(path.join(program, 'manifest.json'), JSON.stringify({
      id: 'agent-platform', kind: 'builtin', version, platform: { os: 'darwin', arch: process.arch },
      backend: { entry: 'backend/agent-platform' }
    }));
    await writeFile(path.join(program, 'backend/agent-platform'),
      '#!/bin/sh\ncase "$1" in\n--version) printf "%s\\n" "' + version + '";;\nquery) printf "  -runtime-dir string\\n" >&2;;\nesac\n',
      { mode: 0o700 });
  }
  const resolve = createCliResolver({ env: { WEBAPP_MANIFEST_PATH: manifestPath },
    home, executable: '/Applications/CuteJ.app/Contents/MacOS/CuteJ' });
  const result = await resolve();
  assert.equal(result.binary, path.join(service, 'v0.5.71', 'backend/agent-platform'));
  assert.equal(result.version, 'v0.5.71');
});
