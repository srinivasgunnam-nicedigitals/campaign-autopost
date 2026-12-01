import { defineWorkspace } from 'vitest/config';

// Unit tests are everything except *.int.test.ts; integration tests (which need
// the docker dev stack) are selected by the root `test:integration` script.
export default defineWorkspace(['packages/*', 'apps/*']);
