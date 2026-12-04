import { randomBytes } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { retireSeeded, type SeededUser, seedPostedPost, seedUser } from './seed';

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

test('every post in one place, with its results, linked from Home', async ({ page }) => {
  const user = await seedUser(1, 0);
  seeded.push(user);
  const [brand] = user.member;
  if (!brand) throw new Error('seed returned no brand');
  const caption = `Weekend offer ${randomBytes(3).toString('hex')}`;
  const { postedId } = await seedPostedPost(brand, user, caption);

  await logIn(page, user);
  // Home: the numbers lead into Posts, and the recent post shows its results.
  await page.goto(`/w/${brand.slug}/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/^Today ·/)).toBeVisible();
  const glance = page.getByRole('list', { name: 'At a glance' });
  await expect(glance).toContainText('1,200');
  await expect(
    page.getByText('1,200 reached · 100 likes · 4 comments · 2 shares · 5 saves · 9 clicks'),
  ).toBeVisible();
  await glance.getByRole('link', { name: /Posted, last 30 days/ }).click();
  await expect(page).toHaveURL(/\/posts\?status=posted$/);

  // Posts: the tab is marked, only posted posts show, and every tab has its count.
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Posts' })).toHaveAttribute('aria-current', 'page');
  const tabs = page.getByRole('navigation', { name: 'Filter posts' });
  await expect(tabs.getByRole('link', { name: /Posted/ })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Posted · 1 post' })).toBeVisible();
  await expect(page.getByText('A draft nobody has sent yet')).toHaveCount(0);
  await tabs.getByRole('link', { name: /All/ }).click();
  await expect(page.getByRole('heading', { name: 'All · 2 posts' })).toBeVisible();
  const search = page.getByRole('button', { name: 'Search', exact: true });
  const list = page.getByRole('link', { name: 'List', exact: true });
  const searchY = await search.evaluate((el) => el.getBoundingClientRect().y);
  const listY = await list.evaluate((el) => el.getBoundingClientRect().y);
  expect(Math.abs(searchY - listY)).toBeLessThan(8);
  await expect(
    page.getByRole('region', { name: 'Did not go out' }).getByText('None'),
  ).toBeVisible();

  // Search keeps working with no scripts involved: it is a plain form.
  await page.getByLabel('Search captions and campaigns').fill(caption.toUpperCase());
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'All · 1 post' })).toBeVisible();

  // The post: its results per platform, a link out, and a way back.
  await page.getByRole('link', { name: new RegExp(caption) }).click();
  await expect(page).toHaveURL(new RegExp(`/posts/${postedId}$`));
  const results = page.getByRole('region', { name: 'Results' });
  await expect(results.getByRole('region', { name: 'Instagram results' })).toContainText('1,000');
  await expect(results.getByRole('link', { name: 'Open on Instagram' })).toHaveAttribute(
    'href',
    'https://www.instagram.com/p/e2e',
  );
  await expect(results.getByRole('region', { name: 'Facebook results' })).toContainText('Clicks');
  await expect(menu.getByRole('link', { name: 'Posts' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: '← All posts' }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${brand.slug}/posts$`));

  // An old Review link still opens the post.
  await page.goto(`/w/${brand.slug}/review/${postedId}`, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(new RegExp(`/posts/${postedId}$`));

  // A phone: nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    `/w/${brand.slug}/posts`,
    `/w/${brand.slug}/home`,
    `/w/${brand.slug}/posts/${postedId}`,
  ]) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      path,
    ).toBeLessThanOrEqual(390);
  }
});
