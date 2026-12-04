import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { retireSeeded, type SeededUser, seedOwner, seedUser } from './seed';

const seeded: SeededUser[] = [];
test.afterAll(async () => {
  await retireSeeded(seeded);
});

async function logIn(page: Page, user: SeededUser) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function ownPage(browser: Browser, user: SeededUser) {
  const page = await (await browser.newContext()).newPage();
  await logIn(page, user);
  return page;
}

/** Opens the brand switcher; a click before hydration does nothing, so try until it opens. */
async function openSwitcher(page: Page) {
  await expect(async () => {
    await page.getByRole('button', { name: /Switch brand/ }).click({ timeout: 1000 });
    await expect(page.getByRole('menuitemradio').first()).toBeVisible({ timeout: 1000 });
  }).toPass();
}

test('the Owner decides which brands a person can switch between', async ({ page, browser }) => {
  const person = await seedUser(1, 1);
  const owner = await seedOwner();
  seeded.push(person, owner);
  const [brandA] = person.member;
  const [brandB] = person.other;
  if (!brandA || !brandB) throw new Error('seed returned too few brands');

  await logIn(page, owner);
  await page.goto('/owner/people', { waitUntil: 'domcontentloaded' });
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page');
  await expect(menu.getByRole('link', { name: 'Owner tools' })).not.toHaveAttribute(
    'aria-current',
    'page',
  );
  const row = page
    .getByRole('list', { name: 'People' })
    .getByRole('listitem')
    .filter({ hasText: person.email });
  await expect(row).toContainText(`${brandA.name}: Creator`);

  // Give the second brand, as Approver.
  await row.getByRole('button', { name: `Edit access for ${person.email}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit access' });
  await expect(dialog.getByRole('checkbox', { name: brandA.name })).toBeChecked();
  const roleB = dialog.getByRole('combobox', { name: `Role in ${brandB.name}` });
  await expect(roleB).toBeDisabled();
  await dialog.getByRole('checkbox', { name: brandB.name }).check();
  await roleB.click();
  await page.getByRole('option', { name: 'Approver' }).click();
  await dialog.getByRole('button', { name: 'Save access' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`Saved access for ${person.email}.`)).toBeVisible();
  await expect(row).toContainText(`${brandB.name}: Approver`);

  // The person can switch between exactly those two, and has no People screen.
  const theirs = await ownPage(browser, person);
  await theirs.goto(`/w/${brandB.slug}/home`, { waitUntil: 'domcontentloaded' });
  await openSwitcher(theirs);
  await expect(theirs.getByRole('menuitemradio')).toHaveCount(2);
  await theirs.keyboard.press('Escape');
  await expect(theirs.getByRole('link', { name: 'People', exact: true })).toHaveCount(0);
  expect((await theirs.goto('/owner/people', { waitUntil: 'domcontentloaded' }))?.status()).toBe(
    404,
  );

  // Take the first one away: gone on their next page.
  await row.getByRole('button', { name: `Edit access for ${person.email}` }).click();
  await dialog.getByRole('checkbox', { name: brandA.name }).uncheck();
  await dialog.getByRole('button', { name: 'Save access' }).click();
  await expect(row).not.toContainText(brandA.name);
  expect(
    (await theirs.goto(`/w/${brandA.slug}/home`, { waitUntil: 'domcontentloaded' }))?.status(),
  ).toBe(404);
  await theirs.goto(`/w/${brandB.slug}/home`, { waitUntil: 'domcontentloaded' });
  // One brand left: its name, with nothing to switch to.
  const menuThere = theirs.getByRole('navigation', { name: 'Main' });
  await expect(menuThere).toContainText(brandB.name);
  await expect(menuThere).not.toContainText(brandA.name);
  await expect(theirs.getByRole('button', { name: /Switch brand/ })).toHaveCount(0);
  await theirs.context().close();
});

test('the Owner invites a new person to two brands, then cancels it', async ({ page }) => {
  const holder = await seedUser(0, 2);
  const owner = await seedOwner();
  seeded.push(holder, owner);
  const [brandA, brandB] = holder.other;
  if (!brandA || !brandB) throw new Error('seed returned too few brands');
  const email = `e2e-invite-${randomBytes(4).toString('hex')}@example.com`;

  await logIn(page, owner);
  await page.goto('/owner/people', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Invite person' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite person' });
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  await expect(dialog.getByRole('alert')).toContainText('tick at least one brand');
  await dialog.getByRole('checkbox', { name: brandA.name }).check();
  await dialog.getByRole('checkbox', { name: brandB.name }).check();
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(`Invite sent to ${email}.`);
  const row = page.getByRole('listitem').filter({ hasText: email });
  await expect(row).toContainText(`Invited: ${brandA.name} (Creator), ${brandB.name} (Creator)`);

  // Nothing sideways on a phone, and every button is a 44px target.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(row).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const button of await row.getByRole('button').all()) {
    expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  page.once('dialog', (d) => void d.accept());
  await row.getByRole('button', { name: `Cancel the invite for ${email}` }).click();
  await expect(row).toHaveCount(0);
});

test('People keeps the last visited brand and can search its posts', async ({ page }) => {
  const person = await seedUser(1, 1);
  const owner = await seedOwner();
  seeded.push(person, owner);
  // Open B so that simply falling back to the first brand cannot satisfy the test.
  const [brand] = person.other;
  const [other] = person.member;
  if (!brand || !other) throw new Error('seed returned too few brands');
  await logIn(page, owner);
  await page.goto(`/w/${brand.slug}/calendar`, { waitUntil: 'domcontentloaded' });
  await page.goto('/owner/people', { waitUntil: 'domcontentloaded' });
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Posts' })).toHaveAttribute(
    'href',
    `/w/${brand.slug}/posts`,
  );
  await expect(menu.getByRole('button', { name: 'Search or jump to' })).toBeEnabled();
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: /words from a post/ }).fill('bread');
  await expect(page.getByRole('button', { name: 'Search posts for “bread”' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openSwitcher(page);
  await page.getByRole('menuitemradio', { name: other.name }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${other.slug}/home$`));
});
