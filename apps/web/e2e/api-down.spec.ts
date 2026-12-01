import { expect, test } from '@playwright/test';

// Needs the opposite set-up from the other specs: the web app running (ideally `next start`, so
// Next's production error handling is what is tested) with the API *stopped*. Opt in with
// E2E_API_DOWN=1; skipped otherwise.
test.skip(!process.env.E2E_API_DOWN, 'set E2E_API_DOWN=1 and stop the API to run this');

test('with the API down, signed-in pages show a plain-English error and a retry', async ({
  page,
  context,
  baseURL,
}) => {
  // Any value gets past middleware (it only checks the cookie exists); the API is what fails.
  await context.addCookies([{ name: 'sid', value: 'e2e-api-down', url: baseURL ?? '' }]);
  for (const path of ['/', '/w/any-brand/home']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByText("We couldn't load this page. Please try again in a moment."),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByText(/Application error|ECONNREFUSED|fetch failed/)).toHaveCount(0);
  }
});
