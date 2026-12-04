import { randomBytes } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { STUB_IG_NAME, STUB_PAGE_NAME, STUB_SYSTEM_TOKEN } from './graph-stub';
import { retireSeeded, type SeededBrand, type SeededUser, seedMember, seedOwner } from './seed';

// The API under test talks to the Graph stub started by global-setup.ts, never real Meta. The
// Meta connection is one global row, so this run replaces the dev database's connection.

const seeded: SeededUser[] = [];
let owner: SeededUser;
let brandB: SeededBrand;

test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await retireSeeded(seeded);
});

// React's hydration mismatches and Radix's accessibility warnings arrive as console errors. The
// browser's own line for an expected 404 (/owner for an admin) is not one of ours.
let consoleErrors: string[] = [];
test.beforeEach(({ page }) => {
  consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) {
      consoleErrors.push(msg.text());
    }
  });
});
test.afterEach(() => {
  expect(consoleErrors).toEqual([]);
});

async function logIn(page: Page, user: SeededUser) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const today = () =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(
    new Date(),
  );

test('the Owner creates a brand, connects Meta, assigns accounts and checks them', async ({
  page,
}) => {
  owner = await seedOwner();
  seeded.push(owner);
  // The access key travels in a request body only, never in a URL.
  const urls: string[] = [];
  page.on('request', (req) => urls.push(req.url()));
  await logIn(page, owner);

  // Owner tools sit under Settings in the menu, for Owners only.
  const menu = page.getByRole('navigation', { name: 'Main' });
  await page.goto('/owner', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Owner tools' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Owner tools' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  // Create brand: lands on the new brand's Settings.
  const name = `E2E ${randomBytes(4).toString('hex')} Brand B`;
  const create = page.getByRole('region', { name: 'Create a brand' });
  await create.getByLabel('Brand name').fill(name);
  await create.getByRole('button', { name: 'Create brand' }).click();
  await expect(page).toHaveURL(/\/w\/[^/]+\/settings$/);
  const slug = /\/w\/([^/]+)\/settings$/.exec(page.url())?.[1];
  if (!slug) throw new Error('no slug in the Settings URL');
  brandB = { name, slug };
  owner.member.push(brandB); // archived in afterAll with the rest
  await expect(page.getByRole('heading', { level: 1, name: `Settings · ${name}` })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Owner tools' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Owner tools' })).not.toHaveAttribute(
    'aria-current',
    'page',
  );

  // Connect Meta through the stub. The dev database may already hold a connection.
  await menu.getByRole('link', { name: 'Owner tools' }).click();
  const meta = page.getByRole('region', { name: 'Connect Meta' });
  const replace = meta.getByRole('button', { name: 'Replace access key' });
  await expect(meta.getByLabel('Access key').or(replace)).toBeVisible();
  if (await replace.isVisible()) await replace.click();
  const key = meta.getByLabel('Access key');
  await expect(key).toHaveAttribute('type', 'password');
  await expect(key).toHaveAttribute('autocomplete', 'off');

  // A key Meta rejects shows the API's message, and stays on the form.
  await meta.getByLabel('Label').fill('E2E stub');
  await key.fill('not-a-key-meta-knows');
  await meta.getByRole('button', { name: 'Connect Meta' }).click();
  await expect(meta.getByRole('alert')).toHaveText("That access key didn't work");

  await key.fill(STUB_SYSTEM_TOKEN);
  await meta.getByRole('button', { name: 'Connect Meta' }).click();
  await expect(meta.getByText(`Connected on ${today()}`)).toBeVisible();
  await expect(meta.getByText('E2E stub')).toBeVisible();
  await expect(meta.getByLabel('Access key')).toHaveCount(0);
  // The key is never echoed, before or after a reload.
  expect(await page.content()).not.toContain(STUB_SYSTEM_TOKEN);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(meta.getByText(`Connected on ${today()}`)).toBeVisible();
  expect(await page.content()).not.toContain(STUB_SYSTEM_TOKEN);
  expect(urls.filter((u) => u.includes(STUB_SYSTEM_TOKEN))).toEqual([]);

  // Assign the stubbed Page and its Instagram account to Brand B.
  const assign = page.getByRole('region', { name: 'Assign accounts' });
  const pageRow = assign.getByRole('checkbox', { name: new RegExp(escapeRe(STUB_PAGE_NAME)) });
  const igRow = assign.getByRole('checkbox', { name: new RegExp(escapeRe(STUB_IG_NAME)) });
  await expect(pageRow).toBeVisible();
  await expect(assign.getByText('Not assigned')).toHaveCount(2);
  await assign.getByRole('combobox', { name: 'Brand' }).click();
  await page.getByRole('option', { name }).click();
  await expect(pageRow).not.toBeChecked();
  await pageRow.check();
  await igRow.check();
  const rowBox = await pageRow.locator('xpath=ancestor::label').boundingBox();
  expect(rowBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await assign.getByRole('button', { name: 'Save' }).click();
  await expect(assign.getByRole('status')).toContainText(`Saved. ${name} now has 2 accounts.`);
  // Each row now names Brand B as its current brand.
  for (const account of [STUB_PAGE_NAME, STUB_IG_NAME]) {
    await expect(
      assign.getByRole('checkbox', { name: new RegExp(`${escapeRe(account)}.*${escapeRe(name)}`) }),
    ).toBeChecked();
  }
  await expect(assign.getByText('Not assigned')).toHaveCount(0);

  // Invites live on People now, not here.
  await expect(page.getByRole('region', { name: 'Invite another Owner' })).toHaveCount(0);

  // Brand B's Settings: the Owner sees everything, and the check runs against the stub.
  await page.goto(`/w/${slug}/settings`, { waitUntil: 'domcontentloaded' });
  const accounts = page.getByRole('region', { name: 'Connected accounts' });
  await expect(accounts.getByText(STUB_PAGE_NAME)).toBeVisible();
  await expect(accounts.getByText(STUB_IG_NAME)).toBeVisible();
  await expect(accounts.getByRole('link', { name: 'Owner tools' })).toHaveAttribute(
    'href',
    '/owner',
  );
  await expect(accounts.getByText('Only the Owner can connect or remove accounts.')).toHaveCount(0);
  await accounts.getByRole('button', { name: 'Check connection' }).click();
  const results = accounts.getByRole('status');
  await expect(results.getByText('Facebook Page: Ready to post')).toBeVisible();
  await expect(results.getByText('Instagram: Ready to post')).toBeVisible();
  await expect(results.getByText('Facebook Page: Ready to post')).toHaveCSS(
    'color',
    'rgb(134, 239, 172)',
  );

  // The self-approval switch is the Owner's, and it saves.
  const team = page.getByRole('region', { name: 'Team' });
  await expect(
    team.getByText('No one else has joined yet. The Owner can open every brand.'),
  ).toBeVisible();
  const selfApproval = team.getByRole('switch', { name: /Let creators approve their own posts/ });
  await expect(selfApproval).toHaveAccessibleName('Let creators approve their own posts: Off');
  await expect(selfApproval).toHaveAttribute('aria-checked', 'false');
  await selfApproval.click();
  await expect(selfApproval).toHaveAccessibleName('Let creators approve their own posts: On');
  await expect(selfApproval).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Creators can now approve their own posts.')).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(selfApproval).toHaveAttribute('aria-checked', 'true');

  const voice = page.getByRole('region', { name: 'Brand voice' });
  await expect(voice.getByLabel('How this brand sounds')).toHaveAttribute(
    'placeholder',
    'For example: warm, simple, a little playful. Never pushy.',
  );
  await expect(voice.getByLabel('Words to avoid')).toHaveAttribute(
    'placeholder',
    'For example: cheap, guaranteed',
  );
  await expect(voice.getByLabel('Brand hashtags')).toHaveAttribute(
    'placeholder',
    'For example: #AiVastra #VirtualTryOn',
  );
  await expect(voice.getByLabel('Past posts that did well')).toHaveAttribute(
    'placeholder',
    'Paste a caption, then a line with ---, then the next one',
  );
  const campaigns = page.getByRole('region', { name: 'Campaigns' });
  await campaigns.getByRole('button', { name: 'New campaign' }).click();
  await expect(campaigns.getByRole('button', { name: 'New campaign' })).toHaveCount(0);
  await expect(campaigns.getByLabel('Offer', { exact: true })).toHaveAttribute(
    'placeholder',
    'For example: 30% off',
  );
  await expect(campaigns.getByLabel('Link', { exact: true })).toHaveAttribute(
    'placeholder',
    'https://…',
  );
  await expect(campaigns.getByText('Starts with https://')).toBeVisible();
  await campaigns.getByRole('button', { name: 'Cancel' }).click();
  await expect(campaigns.getByRole('button', { name: 'New campaign' })).toBeVisible();

  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Search or jump to' });
  await expect(dialog).toBeVisible();
  const before = await dialog.boundingBox();
  if (!before) throw new Error('Search dialog has no bounding box');
  await dialog.getByRole('textbox').fill('zzzz');
  await expect(dialog.getByRole('button', { name: 'Search posts for “zzzz”' })).toBeVisible();
  const after = await dialog.boundingBox();
  if (!after) throw new Error('Search dialog has no bounding box after filtering');
  expect(after.height).toBeLessThan(before.height);
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
});

test('an admin of the brand sees the team and checks accounts, but cannot change who is on it', async ({
  page,
}) => {
  const admin = await seedMember(brandB, 'admin');
  const creator = await seedMember(brandB, 'creator');
  seeded.push(admin, creator);
  await logIn(page, admin);
  await page.goto(`/w/${brandB.slug}/settings`, { waitUntil: 'domcontentloaded' });

  const team = page.getByRole('region', { name: 'Team' });
  await expect(team.getByText(admin.email)).toBeVisible();
  await expect(team.getByText(creator.email)).toBeVisible();
  const accounts = page.getByRole('region', { name: 'Connected accounts' });
  await expect(accounts.getByRole('button', { name: 'Check connection' })).toBeVisible();
  await expect(accounts.getByText('Only the Owner can connect or remove accounts.')).toBeVisible();
  await expect(page.getByRole('switch', { name: /approve their own posts/ })).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Owner tools' }),
  ).toHaveCount(0);
  await expect(page.getByText('Only admins can change brand settings.')).toHaveCount(0);

  // Roles are plain text: no picker, no invite, no way into People.
  await expect(team.getByText('Creator', { exact: true })).toBeVisible();
  await expect(team.getByRole('combobox')).toHaveCount(0);
  await expect(team.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /People/ })).toHaveCount(0);

  // /owner is a 404 for anyone but an Owner.
  const res = await page.goto('/owner', { waitUntil: 'domcontentloaded' });
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible();
});

test('a creator sees Settings read-only', async ({ page }) => {
  const creator = seeded.find((u) => u.email.startsWith('e2e-creator-'));
  if (!creator) throw new Error('the admin test seeds the creator');
  await logIn(page, creator);
  await page.goto(`/w/${brandB.slug}/settings`, { waitUntil: 'domcontentloaded' });

  await expect(
    page.getByRole('heading', { level: 1, name: `Settings · ${brandB.name}` }),
  ).toBeVisible();
  await expect(page.getByText('Only admins can change brand settings.')).toBeVisible();
  const team = page.getByRole('region', { name: 'Team' });
  await expect(team.getByText(creator.email)).toBeVisible();
  // Roles as plain text, no picker, no invite.
  await expect(team.getByRole('combobox')).toHaveCount(0);
  await expect(team.getByText('Admin', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Manage in People' })).toHaveCount(0);
  // No accounts card, so no check; no rename; no switch.
  await expect(page.getByRole('region', { name: 'Connected accounts' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check connection' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save name' })).toHaveCount(0);
  await expect(page.getByRole('switch')).toHaveCount(0);
});

test('Settings and Owner tools fit a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page, owner);
  for (const path of [`/w/${brandB.slug}/settings`, '/owner', '/owner/people']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBeLessThanOrEqual(390);
  }
  // Every control on Settings is a 44px target.
  await page.goto(`/w/${brandB.slug}/settings`, { waitUntil: 'domcontentloaded' });
  const controls = page.getByRole('main').locator('button, [role="combobox"], [role="switch"]');
  await expect(controls.first()).toBeVisible();
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});
