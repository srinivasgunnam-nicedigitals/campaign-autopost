import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUB_BUSINESS_ID, STUB_VERSION, startGraphStub } from './graph-stub';

const apiDir = fileURLToPath(new URL('../../api', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));

/**
 * The root .env without its AI settings, so the run never calls a paid AI provider and the
 * screens show their AI-off wording. (Overriding AI_PROVIDER with an empty value does not work
 * on Windows, where an empty variable is the same as an unset one.)
 */
function envWithoutAi(): string {
  const file = join(tmpdir(), 'cap-e2e.env');
  const lines = existsSync(rootEnv) ? readFileSync(rootEnv, 'utf8').split(/\r?\n/) : [];
  writeFileSync(file, lines.filter((l) => !/^\s*AI_/.test(l)).join('\n'), { mode: 0o600 });
  return file;
}

/** seed.ts loads the root .env into this process, so its AI settings are dropped here too. */
function withoutAi(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const key of Object.keys(out)) if (key.startsWith('AI_')) delete out[key];
  return out;
}

async function healthy(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Starts the Meta Graph stub and an API wired to it, for the whole run; the returned function
 * stops both. The web app is still started by hand (`pnpm --filter @cap/web dev`), pointed at
 * this API: on the default port 4400 that needs nothing, and with E2E_API_PORT set, start the web
 * app with API_INTERNAL_URL=http://127.0.0.1:<port>. Skipped for the API-down spec.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  if (process.env.E2E_API_DOWN) return async () => {};

  const port = Number(process.env.E2E_API_PORT ?? 4400);
  const apiUrl = `http://127.0.0.1:${port}`;
  if (await healthy(apiUrl)) {
    throw new Error(
      `An API is already running on port ${port}. Stop it: the e2e starts its own, wired to the ` +
        'Meta Graph stub. Or set E2E_API_PORT to a free port and start the web app with ' +
        'API_INTERNAL_URL pointing at it.',
    );
  }

  const stub = await startGraphStub();
  // Node's --env-file never overrides a variable already set, so these win over the root .env.
  const api: ChildProcess = spawn(
    process.execPath,
    [`--env-file=${envWithoutAi()}`, '--import', 'tsx', 'src/main.ts'],
    {
      cwd: apiDir,
      env: {
        ...withoutAi(process.env),
        PORT: String(port),
        META_GRAPH_BASE_URL: stub.url,
        META_GRAPH_VERSION: STUB_VERSION,
        META_BUSINESS_ID: STUB_BUSINESS_ID,
      },
      // The API's own logs are not part of the test output; only its exit is.
      stdio: 'ignore',
    },
  );
  let exited: number | null = null;
  api.on('exit', (code) => {
    exited = code ?? -1;
  });

  const stop = async () => {
    if (exited === null) {
      const gone = new Promise<void>((resolve) => api.once('exit', () => resolve()));
      api.kill();
      await gone;
    }
    await stub.close();
  };

  const deadline = Date.now() + 60_000;
  while (!(await healthy(apiUrl))) {
    if (exited !== null || Date.now() > deadline) {
      await stop();
      throw new Error(
        exited !== null
          ? `The e2e API exited with code ${exited} before it was ready`
          : 'The e2e API did not become ready within 60 seconds',
      );
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return stop;
}
