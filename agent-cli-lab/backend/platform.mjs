const safeEnv = new Set(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'WINDIR',
  'PATH', 'PATHEXT', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL']);

export function cliProgram(platform = process.platform) {
  if (platform === 'darwin') return 'agent-platform';
  if (platform === 'win32') return 'agent-platform.exe';
  throw Object.assign(Error('platform_unsupported'), { code: 'platform_unsupported' });
}

export function cliEnvironment(env, platform = process.platform) {
  const inherited = Object.fromEntries(Object.entries(env).filter(([name]) => safeEnv.has(name.toUpperCase())));
  if (platform === 'win32') {
    for (const name of Object.keys(inherited)) {
      if (name === 'PATH' || name.toUpperCase() !== 'PATH') continue;
      inherited.PATH ??= inherited[name];
      delete inherited[name];
    }
  }
  return inherited;
}
