import { defineConfig } from '@playwright/test';

const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const WEBSITE_PORT = Number(process.env.E2E_WEBSITE_PORT ?? 5273);
const DASHBOARD_PORT = Number(process.env.E2E_DASHBOARD_PORT ?? 5274);
const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgresql://lunja:lunja_dev_password@localhost:5432/lunja_village_e2e';
const API_URL = `http://localhost:${API_PORT}`;
const WEBSITE_URL = `http://localhost:${WEBSITE_PORT}`;
const DASHBOARD_URL = `http://localhost:${DASHBOARD_PORT}`;

/**
 * E2E runs against its own throwaway stack: dedicated database (seeded with the demo fixture by
 * tests/e2e/global-setup.ts), API on :4100 and production builds (vite preview) on :5273 / :5274. The main app on
 * :4000 / :5173 / :5174 and its database are not touched.
 */
export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    channel: (process.env.PLAYWRIGHT_CHANNEL as 'chrome' | 'chromium' | undefined) ?? 'chrome',
    headless: true,
    baseURL: WEBSITE_URL,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 12_000,
  },
  webServer: [
    {
      command: `DATABASE_URL='${E2E_DATABASE_URL}' API_PORT=${API_PORT} APP_URL=${WEBSITE_URL} DASHBOARD_URL=${DASHBOARD_URL} LOG_LEVEL=warn pnpm --filter @lunja/api start`,
      url: `${API_URL}/healthz`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: `pnpm --filter @lunja/website build && API_PROXY_TARGET=${API_URL} pnpm --filter @lunja/website exec vite preview --port ${WEBSITE_PORT} --strictPort`,
      url: WEBSITE_URL,
      reuseExistingServer: true,
      timeout: 90_000,
    },
    {
      command: `pnpm --filter @lunja/dashboard build && API_PROXY_TARGET=${API_URL} pnpm --filter @lunja/dashboard exec vite preview --port ${DASHBOARD_PORT} --strictPort`,
      url: DASHBOARD_URL,
      reuseExistingServer: true,
      timeout: 90_000,
    },
  ],
});
