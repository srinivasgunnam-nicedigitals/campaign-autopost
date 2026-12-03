import { expect, type Page, test } from '@playwright/test';
import { retireSeeded, type SeededUser, seedUser } from './seed';

// Seeded rows are archived after the file runs, so they never pile up in dev Owners' switchers.
const seeded: SeededUser[] = [];
async function seed(memberOf: number, notMemberOf: number): Promise<SeededUser> {
  const user = await seedUser(memberOf, notMemberOf);
  seeded.push(user);
  return user;
}
test.afterAll(async () => {
  await retireSeeded(seeded);
});

async function logIn(page: Page, email: string, password: string) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('switch brands, a brand you do not belong to is a 404, and the menu stacks on a phone', async ({
  page,
}) => {
  const user = await seed(2, 1);
  const [brandA, brandB] = user.member;
  const [brandC] = user.other;
  if (!brandA || !brandB || !brandC) throw new Error('seed returned too few brands');

  await logIn(page, user.email, user.password);
  // `/` sends you to your first brand's Home.
  await expect(page).toHaveURL(new RegExp(`/w/${escapeRe(brandA.slug)}/home$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  await expect(page.getByText('Nothing is going out today.')).toBeVisible();

  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  await expect(menu.getByRole('link', { name: 'Calendar' })).not.toHaveAttribute(
    'aria-current',
    'page',
  );

  // Switch brand from Home: same section, new brand.
  const switcher = page.getByRole('button', { name: /Switch brand/ });
  await expect(switcher).toContainText(brandA.name);
  await switcher.click();
  await page.getByRole('menuitemradio', { name: brandB.name }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${escapeRe(brandB.slug)}/home$`));
  await expect(switcher).toContainText(brandB.name);
  // The brand the user is not in is never offered.
  await switcher.click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(2);
  await expect(page.getByRole('menuitemradio', { name: brandC.name })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // From another section, the switch keeps you on that section (keyboard only).
  await menu.getByRole('link', { name: 'Calendar' }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${escapeRe(brandB.slug)}/calendar$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Calendar' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await switcher.focus();
  await page.keyboard.press('Enter');
  // Opened from the keyboard, focus moves into the list (brands are listed by name: A, then B).
  const optionA = page.getByRole('menuitemradio', { name: brandA.name });
  const optionB = page.getByRole('menuitemradio', { name: brandB.name });
  await expect(optionA).toBeFocused();
  await expect(optionB).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(optionB).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(optionA).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/w/${escapeRe(brandA.slug)}/calendar$`));

  // A brand the user does not belong to, and one that does not exist, show the 404 page.
  for (const slug of [brandC.slug, `${brandC.slug}-missing`]) {
    const res = await page.goto(`/w/${slug}/home`, { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'Go to your home page' }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${escapeRe(brandA.slug)}/home$`));

  // At phone width the menu sits above the content, full width, and every link is 44px or taller.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/w/${brandA.slug}/settings`, { waitUntil: 'domcontentloaded' });
  await expect(
    page.getByRole('heading', { level: 1, name: `Settings · ${brandA.name}` }),
  ).toBeVisible();
  // The seeded user is a creator: Settings is read-only for them.
  await expect(page.getByText('Only admins can change brand settings and the team.')).toBeVisible();
  const navBox = await menu.boundingBox();
  const mainBox = await page.getByRole('main').boundingBox();
  if (!navBox || !mainBox) throw new Error('menu or content not rendered');
  expect(navBox.y + navBox.height).toBeLessThanOrEqual(mainBox.y + 1);
  expect(navBox.width).toBeGreaterThan(380);
  const links = menu.getByRole('link');
  await expect(links).toHaveCount(6);
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  // Log out lives at the bottom of the menu.
  await menu.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('a team member with no brands sees an empty state', async ({ page }) => {
  const user = await seed(0, 1);
  await logIn(page, user.email, user.password);
  await expect(
    page.getByRole('heading', { name: "You haven't been added to a brand yet" }),
  ).toBeVisible();
  await expect(page.getByText(/Ask the Owner/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create brand' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});
