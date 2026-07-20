// examples/serve.js — zero-dependency static server for the interactive demos.
//
// The demos are plain ES modules that `import` straight from ../src, so there is no build
// step: we just serve the project root over HTTP and let the browser resolve the module
// graph. Run with `npm run examples` and open the printed URL.
//
// Usage: node examples/serve.js [port]   (default port 8080; PORT env also honored)

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize, sep } from 'node:path';

// Project root (parent of examples/). The `..` URL yields a trailing slash that
// normalize() preserves, so strip it — the ROOT + sep containment check below needs a
// bare directory path.
const ROOT = normalize(fileURLToPath(new URL('..', import.meta.url))).replace(/[\\/]+$/, '');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    let pathname = decodeURIComponent(url.pathname);

    // Land visitors inside examples/ so the demo pages' relative asset paths
    // (`common/…`, `../src/…`) resolve correctly against a `/examples/` base URL.
    if (pathname === '/') {
      res.writeHead(302, { Location: '/examples/' });
      res.end();
      return;
    }
    // Directory request → serve its index.html.
    if (pathname.endsWith('/')) pathname += 'index.html';

    // Resolve against ROOT and refuse anything that escapes it (path traversal guard).
    const filePath = normalize(join(ROOT, pathname));
    if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    const body = await readFile(filePath);
    const mime = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'EISDIR')) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    } else {
      res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Server error');
    }
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Pick another: node examples/serve.js <port>`);
  } else {
    console.error(`Server error: ${err.message}`);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`@geo/paths examples → http://localhost:${PORT}/`);
  console.log('Press Ctrl+C to stop.');
});

process.on('SIGINT', () => {
  console.log('\nStopping.');
  server.close(() => process.exit(0));
});
