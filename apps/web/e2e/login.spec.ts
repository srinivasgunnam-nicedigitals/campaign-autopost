import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

// `/` opens the first brand's Home, or an empty state when the Owner can see no brand yet (a
// fresh database). Either is "home"; a `/` that renders neither (say it stopped redirecting) fails.
// Wait for one of the two screens first: right after login the URL is briefly a bare `/`.
const EMPTY_STATE = /^(Create your first brand|You haven't been added to a brand yet)$/;

async function expectHome(page: Page) {
  const brandHome = page.getByRole('heading', { level: 1, name: 'Home' });
  const emptyState = page.getByRole('heading', { name: EMPTY_STATE });
  await expect(brandHome.or(emptyState)).toBeVisible();
  if (await emptyState.isVisible()) await expect(page).toHaveURL(/\/$/);
  else await expect(page).toHaveURL(/\/w\/[^/]+\/home$/);
}

/** Mints an Owner invite with the real CLI and returns its path (/invite/<token>). */
function createOwnerInvite(email: string): string {
  const out = execSync(`pnpm -s owner:create --email ${email}`, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const link = out.match(/https?:\/\/\S+\/invite\/\S+/)?.[0];
  if (!link) throw new Error('owner:create printed no invite link');
  return new URL(link).pathname;
}

test('owner invite, log out, log in, wrong password', async ({ page, baseURL }) => {
  const email = `e2e-${randomBytes(6).toString('hex')}@example.com`;
  const password = `pw-${randomBytes(8).toString('hex')}`;
  const invitePath = createOwnerInvite(email);

  const inviteRes = await page.goto(invitePath, { waitUntil: 'domcontentloaded' });
  expect(inviteRes?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(page.getByRole('heading', { name: "You're invited as an Owner" })).toBeVisible();
  await expect(page.getByText('At least 10 characters.')).toBeVisible();
  await page.getByLabel('Your name').fill('E2E Owner');
  await page.getByLabel('Choose a password').fill(password);
  await page.getByRole('button', { name: 'Accept invite' }).click();

  await expectHome(page);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  // The link is single-use.
  await page.goto(invitePath, { waitUntil: 'domcontentloaded' });
  await expect(
    page.getByRole('heading', { name: 'This invite link has expired or was already used' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept invite' })).toHaveCount(0);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  // Signed out, the home page sends you to log in.
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Log in' }).click();
  // Next adds its own (empty) role=alert route announcer, so match ours by its text.
  await expect(
    page.getByRole('alert').filter({ hasText: 'Email or password is wrong' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);

  // An off-site `next` is ignored: logging in lands on our own home page.
  const loginRes = await page.goto('/login?next=//evil.example', {
    waitUntil: 'domcontentloaded',
  });
  expect(loginRes?.headers()['referrer-policy']).toBe('no-referrer');
  await page.getByLabel('Email').fill(email.toUpperCase());
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expectHome(page);
  expect(new URL(page.url()).origin).toBe(new URL(baseURL ?? '').origin);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});

test('an unknown invite link shows the expired message and no form', async ({ page }) => {
  await page.goto(`/invite/${randomBytes(16).toString('hex')}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(
    page.getByRole('heading', { name: 'This invite link has expired or was already used' }),
  ).toBeVisible();
  await expect(page.getByLabel('Choose a password')).toHaveCount(0);
});
