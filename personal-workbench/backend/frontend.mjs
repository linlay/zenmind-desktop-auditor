import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function inside(directory, file) {
  const relative = path.relative(directory, file);
  return relative !== '' && relative !== '..' &&
    !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export async function createFrontendHandler(appRoot, { root, index, routeConfig }) {
  const directory = await realpath(path.resolve(appRoot, root));
  const entry = await realpath(path.resolve(directory, index));
  if (!inside(appRoot, directory) || !inside(directory, entry) || !(await stat(entry)).isFile()) {
    throw new Error('Invalid frontend entry');
  }

  return async (pathname, method, response) => {
    if (routeConfig.backendPrefixes.some(prefix => pathname === prefix || pathname.startsWith(prefix + '/'))) {
      return false;
    }

    const reply = (status, headers = {}, body) => {
      response.writeHead(status, headers);
      response.end(body);
      return true;
    };
    if (method !== 'GET' && method !== 'HEAD') return reply(405, { Allow: 'GET, HEAD' });

    let file = entry;
    if (pathname !== '/') {
      try {
        const relative = decodeURIComponent(pathname.slice(1));
        if (/[\\:\0]/.test(relative)) return reply(404);
        const candidate = path.resolve(directory, relative);
        if (!inside(directory, candidate)) return reply(404);
        file = await realpath(candidate);
        if (!inside(directory, file) || !(await stat(file)).isFile()) return reply(404);
      } catch (error) {
        if (error instanceof URIError || ['ENOENT', 'ENOTDIR'].includes(error.code)) return reply(404);
        throw error;
      }
    }

    const body = await readFile(file);
    return reply(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Content-Length': body.length,
      'X-Content-Type-Options': 'nosniff',
    }, method === 'HEAD' ? undefined : body);
  };
}
