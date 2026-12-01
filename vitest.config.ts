import { defineConfig } from 'vitest/config';

// Unit tests are everything except *.int.test.ts; integration tests (which need
// the docker dev stack) are selected by each package's `test:integration` script.
export default defineConfig({
  test: { projects: ['packages/*', 'apps/*'] },
});
