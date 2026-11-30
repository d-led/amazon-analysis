/* Serve the built report (optional — output/report/index.html opens from file://).
 *
 * A preview only: it exists so the page can be opened at an address while it is
 * being edited. Nothing in the report needs it.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

/**
 * The report as a static site.
 *
 * Every answer says `no-store`: a preview that shows the build before last is
 * worse than no preview, because it looks like the change did not happen.
 */
export function createReportServer(dir) {
  const root = path.resolve(dir);

  return http.createServer(async (request, response) => {
    const requested = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.join(root, requested === '/' ? 'index.html' : requested);
    if (!file.startsWith(root)) {
      response.writeHead(403, { 'Cache-Control': 'no-store' }).end('outside the report');
      return;
    }
    try {
      const body = await fs.readFile(file);
      response.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(body);
    } catch {
      response.writeHead(404, { 'Cache-Control': 'no-store' }).end('not here');
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = path.resolve(process.argv[2] || 'output/report');
  const port = Number(process.argv[3] || 8080);
  createReportServer(dir).listen(port, () => {
    process.stdout.write(`report at http://localhost:${port}\n`);
  });
}
