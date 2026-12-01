import { defineConfig, devices } from '@playwright/test';

// Does not start servers: run the API (`pnpm --filter @cap/api dev`) and the web app
// (`pnpm --filter @cap/web dev`) against the docker dev stack first.
export default defineConfig({
  testDir: '.',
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
