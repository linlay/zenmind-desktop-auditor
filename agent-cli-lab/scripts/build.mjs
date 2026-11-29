import { readFile, writeFile, mkdir, cp, mkdtemp, rename, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import JSZip from 'jszip';

const project = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const [, , option, desktopRepo, ...extra] = process.argv;
if (option !== '--desktop-repo' || !desktopRepo || extra.length) {
  throw Error('Usage: npm run build -- --desktop-repo <Desktop checkout>');
}
const desktop = path.resolve(desktopRepo);
const { build: bundleBackend } = require(path.join(desktop, 'node_modules/esbuild'));
const { webappManifestSchema } = await import(pathToFileURL(path.join(desktop, 'contracts/webapp/webapp-manifest-validator.mjs')));
const { validateWebappArchiveLayout, validateWebappPackageDirectory } = require(
  path.join(desktop, 'src/main/modules/webs/webapps/package-validation.js')
);
const source = JSON.parse(await readFile(path.join(project, 'webapp.json'), 'utf8'));
const brandsDir = path.join(desktop, 'brands');
const supportedBrands = (await readdir(brandsDir, { withFileTypes: true })).filter(entry => entry.isDirectory());
const programs = await Promise.all(supportedBrands.map(async entry => {
  const brand = JSON.parse(await readFile(path.join(brandsDir, entry.name, 'brand.json'), 'utf8'));
  return [brand.productName, brand.paths.programDataDirName];
}));
source.appConfig = { ...source.appConfig, platformPrograms: Object.fromEntries(programs) };
const manifest = webappManifestSchema.parse(source);
const build = path.join(project, 'build');
await mkdir(build, { recursive: true });
const staging = await mkdtemp(path.join(build, '.bundle-'));
try {
  const bundle = path.join(staging, manifest.id);
  await mkdir(bundle);
  for (const dir of ['frontend', 'assets', 'platform']) {
    await cp(path.join(project, dir), path.join(bundle, dir), { recursive: true });
  }
  await bundleBackend({
    entryPoints: [path.join(project, 'backend/server.mjs')],
    outfile: path.join(bundle, manifest.backend.command.entry),
    platform: 'node', format: 'esm', target: 'node22', bundle: true
  });
  await writeFile(path.join(bundle, 'webapp.json'), JSON.stringify(manifest, null, 2) + '\n');
  const { files } = validateWebappPackageDirectory(bundle, manifest);
  const zip = new JSZip();
  for (const file of files) zip.file(manifest.id + '/' + file.relativePath, await readFile(file.absolutePath));
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'DOS' });
  const reopened = await JSZip.loadAsync(bytes, { checkCRC32: true });
  validateWebappArchiveLayout(Object.keys(reopened.files), /^webapp-[a-f0-9]{16}$/u);
  const target = path.join(build, 'agent-cli-lab.zip');
  const ready = path.join(staging, 'agent-cli-lab.zip');
  await writeFile(ready, bytes);
  if (process.platform === 'win32') await rm(target, { force: true });
  await rename(ready, target);
  console.log(target);
} finally {
  await rm(staging, { recursive: true, force: true });
}
