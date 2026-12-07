import { execFile } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { saveProvider, seedPlatform } from './resources.mjs';
import { checkSSE, firstChunk, lastChunk } from './sse-check.mjs';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const cases = new Map();
function add(id, command, scope, prepare) {
  cases.set(id, { id, command, scope, prepare });
}

add('version', '--version', '本机', () => ({ args: ['--version'] }));
add('help', '--help', '本机', () => ({ args: ['--help'] }));
for (const cmd of ['query', 'execute', 'catalog']) {
  add(cmd + '-help', cmd + ' --help', '本机', () => ({ args: [cmd, '--help'] }));
}
for (const resource of ['agent', 'model', 'connector', 'skill']) {
  add(resource + '-list', 'catalog ' + resource + ' list', 'Lab 目录', ({ runtimeDir, agent }) => ({
    args: ['catalog', resource, 'list', '--runtime-dir', runtimeDir, ...(resource === 'agent' ? [] : ['--agent', agent])]
  }));
}
add('agent-show', 'catalog agent show', 'Lab 目录', ({ runtimeDir, agent }) => ({
  args: ['catalog', 'agent', 'show', agent, '--runtime-dir', runtimeDir]
}));
add('query-text', 'query --format text', '模型调用', ({ runtimeDir, agent }) => ({
  args: ['query', '--runtime-dir', runtimeDir, '--agent', agent, '--format', 'text', '--timeout', '45s'],
  stdin: '请回复一行简短的中文测试消息。'
}));
add('execute-output', 'execute --format output', '模型调用', async ({ runtimeDir, agent, directory }) => {
  const outputSchema = path.join(directory, 'schema.json');
  await writeFile(outputSchema, JSON.stringify({ type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] }));
  return { args: ['execute', '--runtime-dir', runtimeDir, '--agent', agent, '--format', 'output', '--timeout', '45s',
    '--output-schema', outputSchema, '--message', 'Submit the fixture result. 请用 result_submit 提交 {"ok":true}。'] };
});

async function fixtureServer(handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { port: server.address().port, cleanup() { server.closeAllConnections(); server.close(); } };
}

function modelFrame(delta, finishReason) {
  return 'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] }) + '\n\n';
}

function prepareModelFixture(action, streaming) {
  return async ({ directory }) => {
    const isolated = path.join(directory, 'runtime');
    const source = fileURLToPath(new URL('../platform', import.meta.url));
    await seedPlatform(source, isolated);
    let sendTail;
    const sse = streaming ? checkSSE(action, () => {
      if (!sendTail) return false;
      sendTail();
      return true;
    }) : null;
    const service = await fixtureServer(async (req, res) => {
      try {
        const request = await new Response(req).json();
        const submitted = request.messages?.some(message => message.role === 'tool');
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (action === 'execute' && !submitted) {
          const delta = { tool_calls: [{ index: 0, id: 'lab-fixture-submit', type: 'function',
            function: { name: 'result_submit', arguments: '{"status":"success","output":{"ok":true}}' } }] };
          res.end(modelFrame(delta, 'tool_calls') + 'data: [DONE]\n\n');
        } else if (streaming) {
          sendTail = () => {
            sendTail = undefined;
            res.end(modelFrame({ content: lastChunk }, 'stop') + 'data: [DONE]\n\n');
          };
          res.once('close', () => { sendTail = undefined; });
          res.write(modelFrame({ content: firstChunk }, null));
        } else {
          res.end(modelFrame({ content: 'Lab fixture OK' }, 'stop') + 'data: [DONE]\n\n');
        }
      } catch {
        if (!res.headersSent) res.writeHead(400);
        res.end();
      }
    });
    try {
      await saveProvider(isolated, { baseUrl: 'http://127.0.0.1:' + service.port,
        protocol: 'OPENAI', modelId: 'local-fixture', apiKey: 'lab-fixture' });
      const args = [action, '--runtime-dir', isolated, '--agent', action === 'execute' ? 'lab-executor' : 'lab-assistant',
        ...(streaming ? ['--stream'] : ['--format', 'json']), '--timeout', '15s'];
      if (action === 'execute') {
        const schema = path.join(directory, 'schema.json');
        await writeFile(schema, '{"type":"object","properties":{"ok":{"type":"boolean"}},"required":["ok"]}');
        args.push('--output-schema', schema);
      }
      args.push('--message', 'Run the local CLI fixture.');
      return { args, sse, async cleanup() {
        service.cleanup();
        // Runtime projections are read-only. The fixture owns this temporary tree.
        for (const entry of await readdir(isolated, { recursive: true, withFileTypes: true })) {
          if (entry.isDirectory()) await chmod(path.join(entry.parentPath, entry.name), 0o700);
        }
      } };
    } catch (error) { service.cleanup(); throw error; }
  };
}

for (const action of ['query', 'execute']) {
  add(action + '-fixture', action + ' 使用测试 Provider', '本机夹具', prepareModelFixture(action, false));
  add(action + '-sse', action + ' --stream', '本机 SSE', prepareModelFixture(action, true));
}
add('health', 'healthcheck', '本机夹具', async () => {
  const service = await fixtureServer((req, res) => res.writeHead(req.url === '/healthz' ? 200 : 404).end());
  return { args: ['healthcheck'], env: { SERVER_PORT: String(service.port) }, cleanup: service.cleanup };
});
for (const remote of ['remote', 'profile']) {
  add('catalog-' + remote, 'catalog agent list --' + remote, '本机夹具', async ({ directory }) => {
    const service = await fixtureServer((req, res) => {
      res.writeHead(req.url === '/api/agents' ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, data: [{ key: 'fixture', name: 'Remote fixture' }] }));
    });
    const url = 'http://127.0.0.1:' + service.port;
    if (remote === 'remote') return {
      args: ['catalog', 'agent', 'list', '--remote'], env: { AP_CLI_URL: url }, cleanup: service.cleanup
    };
    const appData = process.platform === 'darwin' ? path.join(directory, 'Library', 'Application Support') : directory;
    const profiles = path.join(appData, 'agent-platform', 'profiles');
    try {
      await mkdir(profiles, { recursive: true });
      await writeFile(path.join(profiles, 'fixture.json'), JSON.stringify({ apiUrl: url }));
    } catch (error) { service.cleanup(); throw error; }
    return { args: ['catalog', 'agent', 'list', '--profile', 'fixture'],
      env: process.platform === 'win32' ? { APPDATA: directory } : { HOME: directory }, cleanup: service.cleanup };
  });
}

const webappFixture = async directory => {
  const source = path.join(directory, 'source');
  await mkdir(path.join(source, 'frontend'), { recursive: true });
  await writeFile(path.join(source, 'frontend/index.html'), '<!doctype html><title>CLI diagnostics fixture</title>');
  await writeFile(path.join(source, 'webapp.json'), JSON.stringify({
    schemaVersion: 2, id: 'webapp-673df94e2b8cf17e', key: 'cli-test-fixture', label: 'CLI fixture',
    version: '1.0.0', target: 'any', hosting: 'platform', minPlatformVersion: '0.5.71', frontend: { root: 'frontend', index: 'index.html' }
  }));
  return source;
};
for (const action of ['check', 'pack', 'unpack']) {
  add('webapp-' + action, 'webapp ' + action, '临时数据', async ({ directory, binary, env, signal }) => {
    const source = await webappFixture(directory);
    const output = path.join(directory, 'fixture.zip');
    if (action === 'unpack') {
      await execute(binary, ['webapp', 'pack', '--source', source, '--output', output],
        { cwd: directory, env, signal, timeout: 8000, windowsHide: true });
      return { args: ['webapp', 'unpack', '--source', output, '--output', path.join(directory, 'unpacked')] };
    }
    return { args: ['webapp', action, '--source', source, ...(action === 'pack' ? ['--output', output] : [])] };
  });
}
for (const action of ['validate', 'migrate', 'status', 'apply']) {
  add('channels-' + action, 'channels ' + action, ['status', 'apply'].includes(action) ? '服务前置条件' : '临时数据',
    async ({ directory }) => {
      await mkdir(path.join(directory, 'configs'));
      await writeFile(path.join(directory, 'configs/channels.yml'), 'mode: disabled\n');
      return { args: ['channels', action, '--config-dir', directory], env: { AP_RUNTIME_DIR: directory } };
    });
}
for (const action of ['import', 'prepare', 'login', 'status', 'logout', 'set-token', 'set-oauth-client']) {
  add('connector-' + action, 'connector-manage ' + action, '校验错误夹具', async ({ directory }) => {
    const args = ['connector-manage', action, '--runtime-dir', directory];
    if (action === 'import') {
      const file = path.join(directory, 'empty.zip');
      await emptyZip(file);
      return { args: [...args, file] };
    }
    args.push('--id', 'fixture');
    if (['set-token', 'set-oauth-client'].includes(action)) {
      const file = path.join(directory, 'fixture.json');
      await writeFile(file, '{}');
      args.push('--credentials-file', file);
    }
    return { args };
  });
}
for (const action of ['check', 'restore']) {
  add('recovery-' + action, 'runtime-recovery --action ' + action, '临时数据', async ({ directory }) => {
    const source = path.join(directory, 'source');
    const config = path.join(directory, 'config');
    await mkdir(path.join(source, 'chats'), { recursive: true });
    await mkdir(config);
    return { args: ['runtime-recovery', '--action', action, '--source', source, '--source-config-dir', config,
      '--ap-runtime-dir', path.join(directory, 'candidate')] };
  });
}

function emptyZip(file) {
  const data = Buffer.alloc(22);
  data.writeUInt32LE(0x06054b50);
  return writeFile(file, data);
}

add('deploy-tools', 'deploy-tools', '临时数据', async ({ directory }) => {
  const source = path.join(directory, 'env.zip');
  const template = path.join(directory, 'template.yml');
  await emptyZip(source);
  await writeFile(template, '{}\n');
  const output = path.join(directory, 'tools.yml');
  return { args: ['deploy-tools', '--env-source', source, '--template', template, '--output', output],
    output };
});
add('resource-sync', 'runtime-resource-sync', '校验错误夹具', async ({ directory }) => {
  const source = path.join(directory, 'env.zip');
  await emptyZip(source);
  return { args: ['runtime-resource-sync', '--ap-runtime-dir', directory, '--runtime-resource-source', source, '--mode', 'manual-import'] };
});
for (const apply of [false, true]) {
  add(apply ? 'migrate-apply' : 'migrate-preview', 'config-migrate' + (apply ? ' --apply' : ''),
    '临时数据', async ({ directory }) => {
      await mkdir(path.join(directory, 'configs'));
      return { args: ['config-migrate', '--config-dir', directory, ...(apply ? ['--apply'] : [])] };
    });
}
for (const action of ['verify', 'refresh-after-signing']) {
  add('builtins-' + action, 'builtins-manifest ' + action, '校验错误夹具', async ({ directory }) => {
    const manifest = '{"schemaVersion":1,"platform":{"os":"darwin","arch":"arm64"},"components":[]}';
    await writeFile(path.join(directory, 'builtins.manifest.json'), manifest);
    return { args: ['builtins-manifest', action, '--bundle-root', directory, ...(action === 'verify' ? [] :
      ['--expected-manifest-sha256', createHash('sha256').update(manifest).digest('hex')])] };
  });
}
add('desktop-jwt', 'check-desktop-jwt', '临时数据', async ({ directory }) => {
  const file = path.join(directory, 'public.pem');
  const profile = path.join(directory, 'profile.json');
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  await writeFile(file, pem);
  await writeFile(profile, JSON.stringify({ version: 1, kid: createHash('sha256').update(der).digest('base64url'),
    issuer: 'urn:zenmind:desktop-local', subject: 'app', audience: 'urn:zenmind:local-app', deviceId: 'lab-fixture' }));
  return { args: ['check-desktop-jwt', file, profile] };
});

export const diagnostics = [...cases.values()].map(({ id, command, scope }) => ({ id, command, scope }));
export function getDiagnostic(id) { return cases.get(id); }
export async function diagnosticFile(file) { return file ? readFile(file, 'utf8') : ''; }
