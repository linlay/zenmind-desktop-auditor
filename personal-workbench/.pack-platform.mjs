import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./', import.meta.url));
const { key, version } = JSON.parse(readFileSync(new URL('./webapp.json', import.meta.url), 'utf8'));
const cli = process.platform === 'win32' ? 'agent-platform.exe' : 'agent-platform';
const options = { cwd: root, stdio: 'inherit' };

execFileSync(cli, ['webapp', 'check'], options);
execFileSync(cli, ['webapp', 'pack', '--output', join('dist', 'platform', `${key}-${version}.zip`)], options);
