import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cliEnvironment, cliProgram } from '../backend/platform.mjs';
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


test('selects native command names and preserves the managed Windows PATH', () => {
  assert.equal(cliProgram('darwin'), 'agent-platform');
  assert.equal(cliProgram('win32'), 'agent-platform.exe');
  assert.throws(() => cliProgram('linux'), { code: 'platform_unsupported' });
  const base = { HOME: '/test', Ap_Cli_Url: 'http://127.0.0.1:1', AP_CLI_TOKEN: 'fixture',
    DESKTOP_ACTION_BRIDGE_TOKEN: 'fixture', AP_RUNTIME_DIR: '/elsewhere' };
  assert.deepEqual(cliEnvironment({ ...base, PATH: '/managed/bin:/usr/bin' }, 'darwin'), { HOME: '/test', PATH: '/managed/bin:/usr/bin' });
  assert.deepEqual(cliEnvironment({ ...base, Path: 'managed;system' }, 'win32'), { HOME: '/test', PATH: 'managed;system' });
  assert.deepEqual(cliEnvironment({ ...base, Path: 'system', PATH: 'managed' }, 'win32'), { HOME: '/test', PATH: 'managed' });
});

test('reports missing PATH command and follows a replaced command without restarting Lab', {
  skip: process.platform !== 'darwin'
}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'CLI PATH 中文 '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = validate({ id: 'job', operation: 'diagnostic', caseId: 'version' });
  const entries = [];
  const controller = new AbortController();
  const run = () => runCli(input, {
    env: { PATH: directory }, tmpRoot: directory, runtimeDir: path.join(directory, 'data'),
    signal: controller.signal, cancel: reason => controller.abort(reason), emit: entry => entries.push(entry)
  });
  const missing = await run();
  assert.equal(missing.failure, 'cli_not_found');
  assert.equal(missing.exitCode, null);
  assert.deepEqual(entries, []);

  for (const version of ['0.5.72', '0.5.73']) {
    const target = path.join(directory, version);
    const next = path.join(directory, 'next');
    await writeFile(target, '#!/bin/sh\nprintf "%s\\n" "' + version + '"\n', { mode: 0o700 });
    await symlink(target, next);
    await rename(next, path.join(directory, 'agent-platform'));
    const result = await run();
    assert.equal(result.ok, true);
    assert.equal(result.stdout.trim(), version);
    assert.equal(entries.at(-1).invocation.program, 'agent-platform');
  }
});
