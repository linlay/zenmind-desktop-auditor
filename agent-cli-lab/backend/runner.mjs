import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { performance } from 'node:perf_hooks';
import { cliEnvironment, cliProgram } from './platform.mjs';
import { diagnosticFile, getDiagnostic } from './cases.mjs';
import { collectQueryOutput } from './query-output.mjs';

const MAX_FILES = 8;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_STDOUT = 8 * 1024 * 1024;
const MAX_STDERR = 128 * 1024;
const RECORD_LIMIT = 64 * 1024;
const operations = ['list', 'show', 'query', 'observe', 'execute', 'diagnostic'];
const agentPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/u;
const keyPattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u;
const readField = (reason) => Object.assign(Error(reason), { code: reason });

function validateFiles(input, named) {
  if (!Array.isArray(input) || input.length > MAX_FILES) throw readField('invalid_files');
  let bytes = 0;
  const names = new Set();
  const fields = new Set();
  return input.map(file => {
    if (!file || typeof file.name !== 'string' || !file.name || file.name.length > 128 ||
        /^[. ]|[. ]$|[<>:"/\\|?*\u0000-\u001f]/u.test(file.name) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(file.name)) throw readField('invalid_file_name');
    if (names.has(file.name.toLowerCase())) throw readField('duplicate_file_name');
    names.add(file.name.toLowerCase());
    if (typeof file.base64 !== 'string' || file.base64.length % 4 || /[^A-Za-z0-9+/=]/u.test(file.base64)) {
      throw readField('invalid_file_content');
    }
    const data = Buffer.from(file.base64, 'base64');
    if (data.toString('base64') !== file.base64) throw readField('invalid_file_content');
    bytes += data.length;
    if (bytes > MAX_FILE_BYTES) throw readField('files_too_large');
    if (named && (typeof file.field !== 'string' || !keyPattern.test(file.field) || file.field === 'request' || fields.has(file.field))) {
      throw readField('invalid_file_field');
    }
    fields.add(file.field);
    return { name: file.name, data, field: file.field };
  });
}

export function validate(input) {
  if (!input || typeof input !== 'object' || !operations.includes(input.operation) ||
      !idPattern.test(input.id ?? '') || typeof input.id !== 'string') throw readField('invalid_arguments');
  const { operation } = input;
  if (operation === 'diagnostic') {
    if (!getDiagnostic(input.caseId) || (input.agentKey !== undefined && (typeof input.agentKey !== 'string' || !agentPattern.test(input.agentKey)))) throw readField('invalid_arguments');
    return { id: input.id, operation, caseId: input.caseId, agentKey: input.agentKey };
  }
  if (operation !== 'list' && (typeof input.agentKey !== 'string' || !agentPattern.test(input.agentKey))) throw readField('invalid_agent');
  if (operation === 'list' || operation === 'show') return { ...input, files: [] };
  if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 8000 || input.message.includes('\0')) {
    throw readField('invalid_message');
  }
  if (input.chatId !== undefined && (operation !== 'query' || typeof input.chatId !== 'string' || !idPattern.test(input.chatId))) {
    throw readField('invalid_chat');
  }
  if (input.skills !== undefined && (!Array.isArray(input.skills) || input.skills.length > 64 ||
      new Set(input.skills).size !== input.skills.length ||
      input.skills.some(id => typeof id !== 'string' || !id || id.length > 128 || /[,\s\0]/u.test(id) || id === 'none') ||
      input.skills.join(',').length > 3000)) throw readField('invalid_skills');
  if (operation === 'execute' && (!input.schema || typeof input.schema !== 'object' || Array.isArray(input.schema))) {
    throw readField('invalid_schema');
  }
  if (input.options !== undefined) {
    const value = input.options;
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some(key => !['timeout', 'requestId', 'accessLevel', 'model', 'planning', 'editing', 'references'].includes(key)) ||
        (value.timeout !== undefined && (!Number.isInteger(value.timeout) || value.timeout < 1 || value.timeout > 300)) ||
        (value.requestId !== undefined && (typeof value.requestId !== 'string' || !idPattern.test(value.requestId))) ||
        (value.accessLevel !== undefined && !['default', 'ask_for_approval', 'auto_approve', 'full_access'].includes(value.accessLevel)) ||
        (value.model !== undefined && (operation === 'execute' || typeof value.model !== 'string' || !agentPattern.test(value.model))) ||
        (value.planning !== undefined && (operation === 'execute' || typeof value.planning !== 'boolean')) ||
        (value.editing !== undefined && (operation === 'execute' || typeof value.editing !== 'boolean')) ||
        (value.references !== undefined && (!Array.isArray(value.references) || value.references.length > 16 ||
          JSON.stringify(value.references).length > 12000 || value.references.some(ref =>
            !ref || !['skill', 'kbase', 'chat'].includes(ref.type) || typeof ref.id !== 'string' ||
            !/^[A-Za-z0-9._:/-]{1,160}$/u.test(ref.id) || Object.keys(ref).some(key => !['type', 'id'].includes(key)))))) {
      throw readField('invalid_cli_options');
    }
  }
  return { ...input, files: validateFiles(input.files ?? [], operation === 'execute') };
}

async function command(input, runtimeDir, directory) {
  const { operation, agentKey, files, chatId } = input;
  const runtime = ['--runtime-dir', runtimeDir];
  if (operation === 'list') {
    return { args: ['catalog', 'agent', 'list', ...runtime] };
  }
  if (operation === 'show') {
    return { args: ['catalog', 'agent', 'show', agentKey, ...runtime] };
  }

  const execute = operation === 'execute';
  const name = execute ? 'execute' : 'query';
  const format = execute ? 'json' : 'jsonl';
  const timeout = (input.options?.timeout ?? 300) + 's';
  const args = [name, ...runtime, '--agent', agentKey, '--format', format, '--timeout', timeout];
  const { requestId, accessLevel, model, planning, editing, references } = input.options ?? {};
  for (const [flag, value] of [['request-id', requestId], ['access-level', accessLevel], ['model', model]]) {
    if (value !== undefined) args.push('--' + flag, value);
  }
  for (const [flag, value] of [['planning', planning], ['editing', editing]]) {
    if (value !== undefined) args.push('--' + flag + '=' + value);
  }
  if (references !== undefined) args.push('--references', JSON.stringify(references));
  if (chatId) args.push('--chat', chatId);
  if (input.skills !== undefined) args.push('--skills', input.skills.join(',') || 'none');
  for (const [index, file] of files.entries()) {
    // A subdirectory preserves the user's basename without allowing collisions with JSON inputs.
    const parent = path.join(directory, String(index));
    await mkdir(parent, { mode: 0o700 });
    const target = path.join(parent, file.name);
    await writeFile(target, file.data, { flag: 'wx', mode: 0o600 });
    args.push('--file', execute ? file.field + '=' + target : target);
  }
  if (!execute) return { args, stdin: input.message };
  const schema = path.join(directory, 'schema.json');
  const data = path.join(directory, 'input.json');
  const schemaJson = JSON.stringify(input.schema);
  const inputJson = JSON.stringify(input.input === undefined ? {} : input.input);
  await writeFile(schema, schemaJson, { mode: 0o600 });
  await writeFile(data, inputJson, { mode: 0o600 });
  args.push('--output-schema', schema, '--input-file', data, '--message=' + input.message);
  return { args, schemaJson, inputJson };
}

function redact(text, secrets) {
  for (const secret of secrets) {
    if (!secret) continue;
    text = text.replaceAll(secret, '<redacted>').replaceAll(JSON.stringify(secret).slice(1, -1), '<redacted>');
  }
  return text.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/gu, '<redacted>');
}

function recordText(text) {
  return text.length > RECORD_LIMIT ? text.slice(0, RECORD_LIMIT) + '\n[余下内容已截断]' : text;
}

export async function runCli(input, { env, tmpRoot, runtimeDir, providerSecret, signal, cancel, emit }) {
  const start = performance.now();
  let program, directory, diagnostic;
  let exitCode = null, exitSignal = null, stderr = '', stdout = '', rawStdout = '', failure = '';
  const identity = input.agentKey ? { agentKey: input.agentKey, ...(input.chatId && { chatId: input.chatId }) } : {};
  const queryOutput = input.operation === 'query' ? collectQueryOutput() : null;
  const jsonlOutput = Boolean(queryOutput || input.operation === 'observe');
  let parsed = null;
  let awaiting, sseCheck;
  const secrets = [runtimeDir, providerSecret];
  try {
    program = cliProgram();
    const safeEnv = cliEnvironment(env);
    if (!safeEnv.PATH?.trim()) throw readField('cli_not_found');
    signal.throwIfAborted();
    directory = await mkdtemp(path.join(tmpRoot, 'call-'));
    secrets.push(directory);
    const diagnosticCase = getDiagnostic(input.caseId);
    if (input.operation === 'diagnostic') diagnostic = await diagnosticCase.prepare({
      binary: program, directory, runtimeDir, env: safeEnv,
      agent: input.agentKey || (input.caseId === 'execute-output' ? 'lab-executor' : 'lab-assistant'), signal
    });
    const execution = diagnostic ?? await command(input, runtimeDir, directory);
    signal.throwIfAborted();
    const invocation = {
      program,
      argv: execution.args.map(arg => redact(arg.replaceAll(runtimeDir, '<Lab 数据目录>')
        .replaceAll(directory, '<临时目录>'), secrets))
    };
    for (const key of ['stdin', 'inputJson', 'schemaJson']) {
      if (execution[key] !== undefined) invocation[key] = recordText(redact(execution[key], secrets));
    }
    const child = spawn(program, execution.args, {
      env: { ...safeEnv, ...execution.env },
      cwd: directory, shell: false, windowsHide: process.platform === 'win32',
      stdio: [execution.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe']
    });
    const stdoutDecoder = new StringDecoder('utf8'), stderrDecoder = new StringDecoder('utf8');
    let pending = '', bytes = 0, errorBytes = 0, killTimer, spawnError;
    const stop = () => {
      if (!child.pid || child.exitCode !== null || child.signalCode) return;
      if (process.platform === 'win32') {
        const systemRoot = safeEnv.SystemRoot || safeEnv.SYSTEMROOT || safeEnv.WINDIR;
        if (!systemRoot) { child.kill(); return; }
        const terminate = spawn(path.join(systemRoot, 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
          { env: safeEnv, windowsHide: true, stdio: 'ignore', shell: false });
        terminate.once('error', () => child.kill());
        terminate.once('exit', code => { if (code !== 0) child.kill(); });
      } else if (process.platform === 'darwin') {
        child.kill('SIGINT');
        killTimer = setTimeout(() => child.kill('SIGKILL'), 5500);
        killTimer.unref();
      }
    };
    const captureLine = (line, ending = '') => {
      const jsonl = redact(line, secrets);
      if (rawStdout.length <= RECORD_LIMIT) {
        rawStdout += (jsonl + ending).slice(0, RECORD_LIMIT + 1 - rawStdout.length);
      }
      return jsonl;
    };
    const sse = diagnostic?.sse;
    const handleLine = (line, ending = '\n') => {
      const jsonl = captureLine(line, ending);
      if (sse) {
        sse.line(line);
        if (rawStdout.length <= RECORD_LIMIT) emit({ type: 'stdout', text: jsonl + '\n' });
        return;
      }
      if (!jsonl.trim()) return;
      try {
        const value = JSON.parse(jsonl);
        if (['request.query', 'chat.start', 'run.start', 'awaiting.ask', 'run.complete'].includes(value.type) && !value.taskId) {
          if (!identity.chatId && typeof value.chatId === 'string' && idPattern.test(value.chatId)) identity.chatId = value.chatId;
          if (!identity.runId && value.chatId === identity.chatId && typeof value.runId === 'string' && idPattern.test(value.runId)) identity.runId = value.runId;
        }
        if (value.type === 'awaiting.ask' && identity.chatId &&
            (!value.chatId || value.chatId === identity.chatId) && (!value.runId || value.runId === identity.runId) &&
            typeof value.awaitingId === 'string' && idPattern.test(value.awaitingId)) {
          identity.awaitingId = value.awaitingId;
          awaiting = value;
        }
        if (queryOutput) {
          const update = queryOutput.add(value, identity);
          if (update) emit({ type: 'query-content', ...update });
        } else emit({ type: 'event', jsonl });
      } catch { failure ||= 'invalid_cli_jsonl'; }
    };
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_STDOUT) { cancel('output_too_large'); return; }
      const text = stdoutDecoder.write(chunk);
      if (!jsonlOutput && !sse) { stdout += text; return; }
      const lines = (pending + text).split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) handleLine(line);
    });
    child.stderr.on('data', chunk => {
      if (errorBytes < MAX_STDERR) stderr += stderrDecoder.write(chunk.subarray(0, MAX_STDERR - errorBytes));
      errorBytes += chunk.length;
    });
    child.once('spawn', () => emit({ type: 'start', invocation, identity: { ...identity } }));
    child.once('error', error => { spawnError = error; });
    const closed = new Promise(resolve => child.once('close', (code, reason) => resolve([code, reason])));
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    if (child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(execution.stdin); }
    [exitCode, exitSignal] = await closed;
    clearTimeout(killTimer);
    signal.removeEventListener('abort', stop);
    const tail = pending + stdoutDecoder.end();
    if (sse) {
      captureLine(tail);
      const problem = sse.finish(tail);
      sseCheck = { ok: !problem && exitCode === 0, message: problem || '已在模型结束前收到正文增量，结束帧完整。' };
      if (problem && exitCode === 0) failure ||= 'invalid_cli_sse';
    } else if (jsonlOutput) {
      if (tail) handleLine(tail, '');
    } else rawStdout = stdout = redact(stdout + tail, secrets);
    stderr = redact(stderr + stderrDecoder.end(), secrets);
    if (errorBytes > MAX_STDERR) stderr += '\n[stderr 已截断]';

    if (diagnostic) {
      if (exitCode === 0 && diagnostic.output) stdout += redact(await diagnosticFile(diagnostic.output), secrets);
    } else if (!jsonlOutput && stdout.trim()) {
      try { parsed = JSON.parse(stdout); } catch { failure ||= 'invalid_cli_stdout'; }
    }
    if (['query', 'execute'].includes(input.operation) && parsed?.chatId &&
        (!input.chatId || parsed.chatId === input.chatId)) {
      for (const field of ['chatId', 'runId', 'awaitingId']) {
        if (typeof parsed[field] === 'string' && idPattern.test(parsed[field])) identity[field] = parsed[field];
      }
    }
    for (const [, field, value] of stderr.matchAll(/\b(chatId|runId|awaitingId)="?([a-zA-Z0-9_-]{1,128})\b/gu)) {
      if (!identity[field]) identity[field] = value;
    }
    if (queryOutput) parsed = queryOutput.result(exitCode, identity);
    if (input.operation === 'query' && exitCode === 0 && (!identity.chatId || !identity.runId || parsed?.chatId !== identity.chatId || typeof parsed?.content !== 'string')) failure ||= 'invalid_query_result';
    if (input.operation === 'execute' && exitCode === 0 && parsed?.status !== 'success') failure ||= 'invalid_execute_result';
    if (exitCode === 0 && ((input.operation === 'list' && !Array.isArray(parsed)) ||
        (input.operation === 'show' && parsed?.agentKey !== input.agentKey))) failure ||= 'invalid_catalog_result';
    if (input.operation === 'observe' && exitCode === 0 && !identity.runId) failure ||= 'invalid_observe_result';
    if (spawnError) {
      exitCode = null;
      failure = spawnError.code === 'ENOENT' ? 'cli_not_found' : 'cli_unavailable';
    } else if (exitCode === 4) failure = 'awaiting';
    else if (exitCode === 3) failure = 'execute_failure';
    else if (exitCode === 124) failure = 'cli_timeout';
    else if (stderr.includes('runtime directory in use')) failure = 'cli_busy';
    else if (exitCode !== 0) failure ||= 'cli_failed';
  } catch (error) {
    if (Number.isInteger(error.code)) {
      exitCode = error.code;
      rawStdout = stdout = redact(error.stdout ?? '', secrets);
      stderr = redact(error.stderr ?? '', secrets);
      failure = 'cli_failed';
    } else {
      if (program && error.path === program && error.code === 'ENOENT') failure = 'cli_not_found';
      else failure = typeof error.code === 'string' && /^[a-z_]+$/u.test(error.code) ? error.code : 'cli_unavailable';
    }
  } finally {
    try { await diagnostic?.cleanup?.(); }
    catch { failure ||= 'temporary_cleanup_failed'; }
    if (directory) {
      try { await rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); }
      catch { failure ||= 'temporary_cleanup_failed'; }
    }
  }
  if (signal.aborted) failure = String(signal.reason || 'cancelled');
  return { type: 'result', ok: !failure, failure, identity, exitCode, exitSignal,
    ...(sseCheck && { sseCheck }),
    ...(failure === 'awaiting' && awaiting && { awaiting }),
    elapsedMs: Math.round(performance.now() - start), stderr, rawStdout: recordText(rawStdout),
    ...(parsed !== null ? { result: parsed } : stdout ? { stdout } : {}) };
}
