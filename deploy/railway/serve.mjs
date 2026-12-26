// Review hosting on Railway: one public port that serves the team screen (dashboard build)
// and forwards /api and /healthz to the API running on 127.0.0.1:4000 in the same container.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.env.PORT || 8080);
const ROOT = new URL('../../apps/dashboard/dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.ico': 'image/x-icon' };

http
  .createServer(async (req, res) => {
    const url = req.url || '/';
    if (url.startsWith('/api/') || url.startsWith('/healthz') || url.startsWith('/readyz')) {
      const up = http.request({ host: '127.0.0.1', port: 4000, path: url, method: req.method, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode || 502, r.headers);
        r.pipe(res);
      });
      up.on('error', () => { res.writeHead(502); res.end('API indisponible'); });
      req.pipe(up);
      return;
    }
    const path = normalize(decodeURIComponent(url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
    const raw = join(ROOT, path);
    const file = raw.endsWith('/') ? join(raw, 'index.html') : raw;
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'x-robots-tag': 'noindex, nofollow', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(body);
    } catch {
      const html = await readFile(join(ROOT, 'index.html'));
      res.writeHead(200, { 'content-type': TYPES['.html'], 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-cache' });
      res.end(html);
    }
  })
  .listen(PORT, '0.0.0.0', () => console.log(`review server on :${PORT}`));
