#!/usr/bin/env node
// Production dashboard static server + same-origin API proxy for the Tailscale serve/funnel endpoint.
// Serves apps/dashboard/dist with SPA fallback, strict security headers and proxies /api/* and /media/* to the API.
// Unlike `vite preview` it has no single-instance lock, so Playwright's E2E preview servers can run alongside it.
//
// Env: DASHBOARD_PORT (default 5280), API_PROXY_TARGET (default http://127.0.0.1:4000), DASHBOARD_DIST (optional).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.DASHBOARD_PORT || 5280);
const API_TARGET = new URL(process.env.API_PROXY_TARGET || 'http://127.0.0.1:4000');
const DIST = path.resolve(process.env.DASHBOARD_DIST || path.join(ROOT, 'apps/dashboard/dist'));

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function hostAllowed(hostHeader) {
  const host = String(hostHeader || '').toLowerCase().replace(/:\d+$/, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.ts.net');
}

function proxyToApi(req, res) {
  const headers = { ...req.headers };
  const remote = req.socket.remoteAddress || '';
  headers['x-forwarded-for'] = headers['x-forwarded-for'] ? `${headers['x-forwarded-for']}, ${remote}` : remote;
  headers['x-forwarded-host'] = headers['x-forwarded-host'] || headers.host || '';
  if (headers['x-forwarded-proto'] === undefined) headers['x-forwarded-proto'] = 'https';
  delete headers['accept-encoding'];
  const upstream = http.request(
    {
      hostname: API_TARGET.hostname,
      port: API_TARGET.port || 80,
      method: req.method,
      path: req.url,
      headers,
      timeout: 60_000,
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: { code: 'BAD_GATEWAY', message: 'API is not reachable' } }));
  });
  req.pipe(upstream);
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad request');
    return;
  }
  if (rel.includes('\0')) {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad request');
    return;
  }
  let filePath = path.resolve(DIST, `.${rel}`);
  if (filePath !== DIST && !filePath.startsWith(DIST + path.sep)) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Forbidden');
    return;
  }
  let stat = null;
  try {
    stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      stat = fs.statSync(filePath);
    }
  } catch {
    stat = null;
  }
  // SPA fallback for extension-less routes
  if (!stat || !stat.isFile()) {
    if (path.extname(rel)) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    filePath = path.join(DIST, 'index.html');
    try {
      stat = fs.statSync(filePath);
    } catch {
      res.writeHead(503, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
      res.end('Dashboard build not found');
      return;
    }
  }
  const ext = path.extname(filePath).toLowerCase();
  const isIndex = filePath === path.join(DIST, 'index.html');
  const headers = {
    ...SECURITY_HEADERS,
    'content-type': MIME[ext] || 'application/octet-stream',
    'content-length': stat.size,
    'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-store',
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  if (!hostAllowed(req.headers.host)) {
    res.writeHead(403, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden host');
    return;
  }
  const method = (req.method || 'GET').toUpperCase();
  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad request');
    return;
  }
  if (pathname.startsWith('/api/') || pathname === '/api' || pathname.startsWith('/media/') || pathname === '/media') {
    proxyToApi(req, res);
    return;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
    return;
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[dashboard-preview] serving ${DIST} on http://127.0.0.1:${PORT} (API proxy → ${API_TARGET.origin})`);
});
