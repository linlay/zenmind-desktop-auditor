import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';

const providerFile = 'registries/providers/lab-provider.yml';
const modelFile = 'registries/models/lab-default.yml';
export const protocols = ['OPENAI', 'OPENAI_RESPONSES', 'ANTHROPIC', 'GEMINI'];

async function readManaged(directory, file) {
  const target = path.join(directory, file);
  try {
    if (!(await lstat(target)).isFile()) throw Error('invalid config file');
    const data = yaml.load(await readFile(target, 'utf8'));
    if (data === undefined) return {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('invalid config file');
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

export async function seedPlatform(source, target) {
  await mkdir(target, { recursive: true, mode: 0o700 });
  if (!(await lstat(target)).isDirectory()) throw Error('Invalid Lab runtime directory');
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const destination = path.join(target, entry.name);
    const origin = path.join(source, entry.name);
    if (entry.isDirectory()) await seedPlatform(origin, destination);
    else if (entry.isFile()) {
      try { await copyFile(origin, destination, constants.COPYFILE_EXCL); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    } else {
      throw Error('Invalid Platform package resource');
    }
  }
}

function invalid(code = 'invalid_provider') { throw Object.assign(Error(code), { code, status: 400 }); }

export async function readProvider(directory) {
  const provider = await readManaged(directory, providerFile);
  const model = await readManaged(directory, modelFile);
  return { baseUrl: provider.baseUrl, protocol: model.protocol, modelId: model.modelId, apiKey: provider.apiKey, endpointPath: provider.protocols?.[model.protocol]?.endpointPath ?? provider.endpointPath };
}

export function publicProvider({ baseUrl, protocol, modelId, apiKey, endpointPath }) {
  return { baseUrl, protocol, modelId, endpointPath, configured: Boolean(typeof apiKey === 'string' && apiKey.trim()), protocols };
}

async function replace(target, data) {
  const temporary = path.join(path.dirname(target), '.lab-' + randomUUID() + '.tmp');
  try {
    const contents = yaml.dump(data, { lineWidth: -1, noRefs: true, forceQuotes: true, quotingType: '"' });
    await writeFile(temporary, contents, { mode: 0o600, flag: 'wx' });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function replacePair(directory, provider, model, previousModel) {
  await replace(path.join(directory, modelFile), model);
  try { await replace(path.join(directory, providerFile), provider); }
  catch (error) {
    await replace(path.join(directory, modelFile), previousModel);
    throw error;
  }
}

export async function initializePlatform(source, directory) {
  await seedPlatform(source, directory);
  const queryAgentFile = 'agents/lab-assistant/agent.yml';
  const originalAgent = { key: 'lab-assistant', name: 'Lab 助手', mode: 'GENERAL',
    modelConfig: { modelKey: 'lab-default' }, toolConfig: { tools: ['result_submit', 'ask_user_question'] } };
  if (isDeepStrictEqual(await readManaged(directory, queryAgentFile), originalAgent)) {
    await replace(path.join(directory, queryAgentFile), await readManaged(source, queryAgentFile));
  }
  const current = await readManaged(directory, providerFile);
  const currentModel = await readManaged(directory, modelFile);
  // Upgrade only the unconfigured OpenAI sample shipped before this preset.
  if (current.key !== 'lab-provider' || current.baseUrl !== 'https://api.openai.com' ||
      current.apiKey || current.useSsoIdToken || currentModel.key !== 'lab-default' ||
      currentModel.modelId !== 'gpt-4.1-mini' || currentModel.protocol !== 'OPENAI') return;
  await replacePair(directory, await readManaged(source, providerFile), await readManaged(source, modelFile), currentModel);
}

export async function saveProvider(directory, input) {
  if (!input || typeof input.baseUrl !== 'string' || input.baseUrl.length > 512 ||
      typeof input.modelId !== 'string' || !/^[^\s\u0000-\u001f]{1,180}$/u.test(input.modelId) ||
      !protocols.includes(input.protocol) || (input.endpointPath && (typeof input.endpointPath !== 'string' ||
        !/^\/[A-Za-z0-9%._~:/{}-]{1,255}$/u.test(input.endpointPath) || input.endpointPath.startsWith('//') ||
        input.endpointPath.split('/').some(part => part === '.' || part === '..'))) || (input.apiKey !== undefined &&
        (typeof input.apiKey !== 'string' || input.apiKey.length > 4096 || /[\r\n\0]/u.test(input.apiKey)))) invalid();
  let endpoint;
  try { endpoint = new URL(input.baseUrl); } catch { invalid('invalid_provider_url'); }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(endpoint.hostname)))) {
    invalid('invalid_provider_url');
  }
  const previous = await readManaged(directory, providerFile);
  const previousModel = await readManaged(directory, modelFile);
  const baseUrl = endpoint.href.replace(/\/+$/u, '');
  // Reusing a saved credential is appropriate only for the same provider URL.
  const apiKey = input.apiKey?.trim() || (baseUrl === previous.baseUrl ? previous.apiKey : '');
  if (!apiKey) invalid('provider_key_required');
  const sameProvider = baseUrl === previous.baseUrl;
  const sameModel = sameProvider && input.modelId === previousModel.modelId && input.protocol === previousModel.protocol;
  const provider = { ...(sameProvider ? previous : {}), key: 'lab-provider', baseUrl, apiKey };
  const route = { ...provider.protocols?.[input.protocol] };
  if (input.endpointPath) route.endpointPath = input.endpointPath;
  else delete route.endpointPath;
  if (Object.keys(route).length || provider.protocols?.[input.protocol]) {
    provider.protocols = { ...provider.protocols, [input.protocol]: route };
  }
  const model = { ...(sameModel ? previousModel : { name: 'Lab 默认模型' }), key: 'lab-default', provider: 'lab-provider',
    type: 'chat', isFunction: true, protocol: input.protocol, modelId: input.modelId };
  await replacePair(directory, provider, model, previousModel);
  return publicProvider({ ...provider, ...model, endpointPath: route.endpointPath });
}
