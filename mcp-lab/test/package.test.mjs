import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { root } from './helpers.mjs';
test('ZIP has an independent identity, exact generated SDK, icon and complete audited runtime source', async () => {
  const zip = await JSZip.loadAsync(await readFile(path.join(root, 'build/mcp-lab.zip')), { checkCRC32: true });
  const names = Object.keys(zip.files).filter(name => !zip.files[name].dir); const roots = new Set(names.map(name => name.split('/')[0])); assert.equal(roots.size, 1);
  const id = [...roots][0]; const manifest = JSON.parse(await zip.file(id + '/webapp.json').async('string'));
  assert.equal(manifest.id, 'webapp-9c53ac60f3538006'); assert.equal(manifest.target, 'any'); assert.equal(manifest.key, 'mcp-lab');
  for (const file of ['frontend/index.html', 'frontend/app.mjs', 'frontend/protocol.mjs', 'frontend/styles.css', 'frontend/icon.svg', 'backend/server.mjs', 'assets/icon.svg', 'docs/architecture.md']) assert.equal(await zip.file(id + '/' + file).async('string'), await readFile(path.join(root, file), 'utf8'));
  assert.ok(names.every(name => !/(?:^|\/)(?:node_modules|test|scripts|\.git|\.env[^/]*)(?:\/|$)/.test(name)));
  const sdk = await zip.file(id + '/backend/bridge.mjs').async('nodebuffer'); const info = JSON.parse(await zip.file(id + '/frontend/build-info.json').async('string'));
  assert.equal(createHash('sha256').update(sdk).digest('hex'), info.sdkSha256); assert.equal(info.method, 'mcp.invoke');
});
