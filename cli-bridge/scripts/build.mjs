import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const [option, checkout, ...rest] = process.argv.slice(2)
if (option !== '--desktop-repo' || !checkout || rest.length) {
  throw new Error('Usage: node scripts/build.mjs --desktop-repo <Desktop checkout>')
}
const desktop = path.resolve(checkout)
const require = createRequire(path.join(desktop, 'package.json'))
const JSZip = require('jszip')
const { validateWebappArchiveLayout, validateWebappPackageDirectory } = require(
  path.join(desktop, 'src/main/modules/webs/webapps/package-validation.js')
)
const contract = path.join(desktop, 'contracts/webapp')
const { webappManifestSchema } = await import(pathToFileURL(path.join(contract, 'webapp-manifest-validator.mjs')))
const manifest = webappManifestSchema.parse(JSON.parse(await readFile(path.join(root, 'webapp.json'), 'utf8')))
const bundledSdk = await readFile(path.join(root, 'backend/bridge.mjs'))
if (!bundledSdk.equals(await readFile(path.join(contract, 'bridge.mjs')))) {
  throw new Error('Sync backend/bridge.mjs with the Desktop generated contract before building.')
}

const { files } = validateWebappPackageDirectory(root, manifest)
const archive = new JSZip()
for (const file of files) {
  if (['webapp.json', 'assets/', 'backend/', 'frontend/'].some(entry =>
      entry.endsWith('/') ? file.relativePath.startsWith(entry) : file.relativePath === entry)) {
    archive.file(`${manifest.id}/${file.relativePath}`, await readFile(file.absolutePath))
  }
}
const bytes = await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
const verified = await JSZip.loadAsync(bytes, { checkCRC32: true })
validateWebappArchiveLayout(Object.keys(verified.files), /^webapp-[a-f0-9]{16}$/u)
const build = path.join(root, 'build')
await mkdir(build, { recursive: true })
const target = path.join(build, `cli-bridge-auditor-${manifest.version}.zip`)
await writeFile(target, bytes)
console.log(target)
