import { once } from 'node:events';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export async function bundlePath() { const value = JSON.parse(await readFile(path.join(root, 'build/bundle.json'), 'utf8')); const dir = path.resolve(root, 'build', value.packagePath); if (!dir.startsWith(path.join(root, 'build') + path.sep)) throw Error('Invalid bundle path'); return dir; }
export async function listen(server) { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return 'http://127.0.0.1:' + server.address().port; }
export const headers = origin => ({ Origin: origin, 'X-MCP-Lab': '1', 'Content-Type': 'application/json' });
export function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
export async function deadline(promise) { let timer; try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Timed out')), 3000); })]); } finally { clearTimeout(timer); } }
