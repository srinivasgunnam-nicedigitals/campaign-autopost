import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';

// Unit tests only: Playwright specs under e2e/ need a running api + web and have their own runner.
export default defineProject({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    name: 'web',
    include: ['test/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'e2e/**'],
  },
});
