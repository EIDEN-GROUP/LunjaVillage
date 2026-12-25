import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiTarget = process.env.API_PROXY_TARGET || 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    strictPort: true,
    host: '127.0.0.1',
    // Allow access through `tailscale serve` (https://<machine>.<tailnet>.ts.net) on the private tailnet.
    allowedHosts: ['.ts.net'],
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false, xfwd: true },
      '/media': { target: apiTarget, changeOrigin: false, xfwd: true },
    },
  },
  preview: {
    // Production build preview used by `pnpm dev`/background mode and published via `tailscale serve|funnel`.
    host: '127.0.0.1',
    allowedHosts: ['.ts.net'],
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    },
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false, xfwd: true },
      '/media': { target: apiTarget, changeOrigin: false, xfwd: true },
    },
  },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1200 },
});
