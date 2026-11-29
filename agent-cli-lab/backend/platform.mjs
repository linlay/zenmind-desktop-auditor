import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readFile, readdir, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const probe = promisify(execFile);
const versions = new Intl.Collator('en', { numeric: true });
function compareVersions(left, right) {
  const [leftCore, leftPre] = left.replace(/^v/u, '').split('+')[0].split(/-(.*)/u);
  const [rightCore, rightPre] = right.replace(/^v/u, '').split('+')[0].split(/-(.*)/u);
  return versions.compare(leftCore, rightCore) || Number(!leftPre) - Number(!rightPre) ||
    versions.compare(leftPre ?? '', rightPre ?? '');
}
const validVersion = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const safeSegment = /^[^<>:"/\\|?*\u0000-\u001f]+$/u;
const safeEnv = new Set(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'WINDIR',
  'PATH', 'PATHEXT', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL']);

function unavailable(code) {
  return Object.assign(Error(code), { code });
}

async function readConfig(file) {
  if (!file) return {};
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

export function cliEnvironment(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => safeEnv.has(name.toUpperCase())));
}

export function platformLayout(platform, env, home) {
  if (platform === 'darwin') {
    return { path: path.posix, appData: path.posix.join(home, 'Library', 'Application Support'), os: 'darwin', name: 'agent-platform' };
  }
  if (platform === 'win32') {
    return { path: path.win32, appData: env.APPDATA || path.win32.join(home, 'AppData', 'Roaming'), os: 'windows', name: 'agent-platform.exe' };
  }
  throw unavailable('platform_unsupported');
}

function inside(paths, root, candidate) {
  const relative = paths.relative(root, candidate);
  return relative && relative !== '..' && !relative.startsWith('..' + paths.sep) && !paths.isAbsolute(relative);
}

async function inspectBinary(candidate, layout) {
  const { path: paths, name } = layout;
  if (typeof candidate !== 'string' || !paths.isAbsolute(candidate) || (layout.os === 'windows' && !/^[a-zA-Z]:[\\/]/u.test(candidate)) ||
      paths.basename(candidate).toLowerCase() !== name) throw unavailable('invalid_cli_path');
  const binary = await realpath(candidate).catch(error => {
    if (error.code === 'ENOENT') throw unavailable('cli_not_found');
    throw error;
  });
  const info = await stat(binary);
  if (!info.isFile() || paths.basename(binary).toLowerCase() !== name) throw unavailable('invalid_cli_path');
  if (layout.os === 'darwin') await access(binary, constants.X_OK);
  return { binary, fingerprint: [binary, info.dev, info.ino, info.mtimeMs, info.size].join('\0') };
}

async function installedBinary(programs, executable, layout, arch) {
  const { path: paths, appData } = layout;
  const app = paths.basename(executable).replace(/\.exe$/iu, '').toLowerCase();
  const valid = Object.entries(programs ?? {}).filter(([, folder]) => typeof folder === 'string' &&
    safeSegment.test(folder) && folder !== '.' && folder !== '..');
  const matched = valid.find(([product]) => product.toLowerCase() === app);
  const roots = new Set(matched ? [matched[1]] : valid.map(([, folder]) => folder));
  const installations = [];
  const expectedArch = arch === 'x64' ? 'amd64' : arch;
  for (const folder of roots) {
    const service = paths.join(appData, folder, 'services', 'agent-platform');
    let entries;
    try { entries = await readdir(service, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }

    const versionFolders = entries.filter(entry => entry.isDirectory() && validVersion.test(entry.name));
    versionFolders.sort((left, right) => compareVersions(right.name, left.name));
    for (const version of versionFolders) {
      const program = await realpath(paths.join(service, version.name));
      const manifest = await readConfig(paths.join(program, 'manifest.json'));
      const manifestArch = manifest.platform?.arch === 'x64' ? 'amd64' : manifest.platform?.arch;
      if (manifest.kind !== 'builtin' || manifest.id !== 'agent-platform' || manifest.version !== version.name ||
          manifest.platform?.os !== layout.os || manifestArch !== expectedArch) continue;
      const entry = manifest.backend?.entry;
      if (typeof entry !== 'string' || paths.isAbsolute(entry) || /^[a-zA-Z]:/u.test(entry)) throw unavailable('invalid_cli_path');
      const candidate = paths.resolve(program, entry);
      if (!inside(paths, program, candidate)) throw unavailable('invalid_cli_path');
      const inspected = await inspectBinary(candidate, layout);
      if (!inside(paths, program, inspected.binary)) throw unavailable('invalid_cli_path');
      installations.push(inspected);
      break;
    }
  }
  if (installations.length === 0) throw unavailable('cli_not_found');
  if (installations.length > 1) throw unavailable('cli_path_required');
  return installations[0];
}

export function createCliResolver({ env, platform = process.platform, arch = process.arch, executable = process.execPath,
  home = os.homedir() }) {
  let verified;
  return async function resolve(signal) {
    const layout = platformLayout(platform, env, home);
    try {
      const config = await readConfig(env.WEBAPP_USER_CONFIG_PATH);
      const override = typeof config?.platformBinary === 'string' ? config.platformBinary.trim() : '';
      const manifest = override ? null : await readConfig(env.WEBAPP_MANIFEST_PATH);
      const info = override ? await inspectBinary(override, layout) :
        await installedBinary(manifest?.appConfig?.platformPrograms, executable, layout, arch);
      if (verified?.fingerprint === info.fingerprint) return verified;
      const options = { env: cliEnvironment(env), shell: false, windowsHide: platform === 'win32', signal, timeout: 5000, maxBuffer: 64 * 1024 };
      const { stdout } = await probe(info.binary, ['--version'], options);
      const version = stdout.trim();
      const help = await probe(info.binary, ['query', '--help'], options);
      if (!validVersion.test(version) || !/^\s*--?runtime-dir\s+string\s*$/mu.test(help.stdout + '\n' + help.stderr)) {
        throw unavailable('cli_upgrade_required');
      }
      verified = { ...info, version };
      return verified;
    } catch (error) {
      if (['invalid_cli_path', 'cli_upgrade_required', 'cli_not_found', 'cli_path_required'].includes(error.code)) throw error;
      throw unavailable('cli_unavailable');
    }
  };
}
