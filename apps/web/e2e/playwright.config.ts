import { defineConfig, devices } from '@playwright/test';

// Needs the docker dev stack and the web app (`pnpm --filter @cap/web dev`). The API is started by
// global-setup.ts, wired to a Meta Graph stub, so do not run your own on the same port.
export default defineConfig({
  testDir: '.',
  globalSetup: './global-setup.ts',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
