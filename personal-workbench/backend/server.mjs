import {realpathSync as resolveEntryPath, readFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createFrontendHandler} from './frontend.mjs';
import {openStore,databasePath} from './store.mjs';
import { createWorkbenchServer } from './app.mjs';
import { createWeatherService } from './services/weather.mjs';

// Retain the existing test/integration entry point.
export function createWeatherServer(fetcher = fetch) {
  return createWorkbenchServer({ weather: createWeatherService({ fetcher }) });
}
export { createWorkbenchServer };

if (process.argv[1] && import.meta.url === pathToFileURL(resolveEntryPath(process.argv[1])).href) {
  const serveFrontend = process.argv.includes('--serve-frontend');
  const rawPort = process.env.PORT || (serveFrontend ? '5177' : '0');
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port > 65535) throw new Error('Invalid PORT');
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('HOST must be a loopback address');
  let frontend;
  if (serveFrontend) {
    const appRoot = resolveEntryPath(fileURLToPath(new URL('../', import.meta.url)));
    const manifest = JSON.parse(readFileSync(new URL('../webapp.json', import.meta.url), 'utf8'));
    try {
      frontend = await createFrontendHandler(appRoot, manifest.frontend);
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('Frontend is missing. Run npm run build:webapp first.', { cause: error });
      throw error;
    }
  }
  const server = createWorkbenchServer({store:openStore(databasePath()), frontend});
  server.on('error', error => {
    console.error(`Workbench server failed: ${error.code || 'unknown'}`);
    process.exitCode = 1;
  });
  server.listen(port, host, () => console.log(`Personal workbench backend listening on ${server.address().port}`));
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => process.exit(0));
    setTimeout(() => { server.closeAllConnections(); process.exit(0); }, 2000).unref();
  };
  // Desktop owns platform-specific process-tree termination; both platforms use this HTTP server.
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, shutdown);
}
