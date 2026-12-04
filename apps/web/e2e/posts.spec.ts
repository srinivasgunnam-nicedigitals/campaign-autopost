import { LIMITS } from '@cap/shared';
import { expect, type Page, test } from '@playwright/test';
import { retireSeeded, type SeededUser, seedMember, seedPost, seedUser } from './seed';

// Needs the dev stack (Postgres, Redis, MinIO). AI is left off: captions are typed by hand.
const seeded: SeededUser[] = [];
test.afterAll(async () => {
  await retireSeeded(seeded);
});

// A 1x1 PNG, enough for the upload to be accepted and shown.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

async function logIn(page: Page, user: SeededUser) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/w\/.+\/home$/);
}

async function newPost(page: Page, slug: string) {
  await page.goto(`/w/${slug}/new`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PIXEL });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/posts\/[0-9a-f-]{36}$/);
}

test('a creator sends a post for approval and an approver schedules it', async ({ browser }) => {
  const creator = await seedUser(1, 0);
  seeded.push(creator);
  const brand = creator.member[0];
  if (!brand) throw new Error('no brand seeded');
  const approver = await seedMember(brand, 'approver');
  seeded.push(approver);

  const maker = await (await browser.newContext()).newPage();
  await logIn(maker, creator);
  await newPost(maker, brand.slug);
  await expect(maker.getByLabel('Instagram caption')).toBeVisible();
  await expect(
    maker.getByRole('group', { name: 'Other versions of the Instagram caption' }),
  ).toHaveCount(0);
  await maker.getByLabel('Instagram caption').fill('Fresh from the oven #bakery');
  await maker.getByLabel('Facebook caption').fill('Fresh from the oven');
  // A creator never gets the approve button.
  await expect(maker.getByRole('button', { name: 'Approve and schedule' })).toHaveCount(0);
  await maker.getByRole('button', { name: 'Send for approval' }).click();
  await expect(maker.getByText('Sent for approval.')).toBeVisible();
  const url = maker.url();

  const checker = await (await browser.newContext()).newPage();
  await logIn(checker, approver);
  await checker.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(checker.getByRole('img', { name: 'Uploaded photo' })).toBeVisible();
  // The picture really loads from storage, not just the tag.
  await expect
    .poll(() =>
      checker
        .getByRole('img', { name: 'Uploaded photo' })
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  // Editing and approving in one go keeps the edit.
  await checker.getByLabel('Instagram caption').fill('Warm bread, right now');
  await checker.getByRole('button', { name: 'Approve and schedule' }).click();
  await expect(checker.getByText('Approved and scheduled.')).toBeVisible();
  await expect(checker.getByLabel('Instagram caption')).toHaveValue('Warm bread, right now');

  await checker.goto(`/w/${brand.slug}/calendar`, { waitUntil: 'domcontentloaded' });
  await expect(checker.getByRole('link', { name: /Warm bread/ })).toBeVisible();

  // At phone width the post screen does not scroll sideways.
  await checker.setViewportSize({ width: 390, height: 844 });
  for (const path of [url, `/w/${brand.slug}/calendar`, `/w/${brand.slug}/new`]) {
    await checker.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(checker.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await checker.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  }

  await checker.goto(url, { waitUntil: 'domcontentloaded' });
  await checker.getByRole('button', { name: 'Take off the schedule' }).click();
  await expect(checker.getByRole('button', { name: 'Approve and schedule' })).toBeVisible();
});

test('Review opens the first draft when nothing is waiting', async ({ page }) => {
  const user = await seedUser(1, 0);
  const brand = user.member[0];
  if (!brand) throw new Error('no brand seeded');
  const admin = await seedMember(brand, 'admin');
  seeded.push(user, admin);

  const draftId = await seedPost(brand, admin, {
    platforms: ['instagram'],
    instagramCaption: 'Warm bread is back',
  });
  await logIn(page, admin);
  const review = `/w/${brand.slug}/review`;
  await page.goto(review, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 2, name: /Warm bread is back/ })).toBeVisible();
  await expect(page.getByText(/Posts show up here once someone/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Warm bread is back/ })).toHaveAttribute(
    'aria-current',
    'true',
  );

  await seedPost(brand, admin, {
    platforms: ['instagram'],
    instagramCaption: 'Sourdough for Saturday',
    status: 'in_review',
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(
    page.getByRole('heading', { level: 2, name: /Sourdough for Saturday/ }),
  ).toBeVisible();
  await page.goto(`${review}?post=${draftId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 2, name: /Warm bread is back/ })).toBeVisible();
});

test('the post editor keeps the main draft first and the steps on a single row', async ({
  page,
}) => {
  const user = await seedUser(1, 0);
  seeded.push(user);
  const brand = user.member[0];
  if (!brand) throw new Error('no brand seeded');
  const postId = await seedPost(brand, user, {
    platforms: ['instagram', 'facebook'],
    instagramCaption: 'Warm bread is back',
    facebookCaption: 'Fresh from the oven',
    hashtags: ['#Bakery'],
    aiStatus: 'done',
    ai: { summary: 'A loaf of bread', alternatives: ['Fresh bread for the weekend'], issues: [] },
  });
  await logIn(page, user);
  await page.goto(`/w/${brand.slug}/posts/${postId}`, { waitUntil: 'domcontentloaded' });
  const form = page.getByRole('main');
  const ig = form.getByLabel('Instagram caption');
  const versions = form.getByRole('group', { name: 'Other versions of the Instagram caption' });
  await expect(versions).toBeVisible();
  const captionY = await ig.evaluate((el) => el.getBoundingClientRect().y);
  const versionsY = await versions.evaluate((el) => el.getBoundingClientRect().y);
  expect(captionY).toBeLessThan(versionsY);
  await expect(form.getByLabel('Photo description (for screen readers)')).toHaveJSProperty(
    'tagName',
    'TEXTAREA',
  );
  await expect(form.getByText(`19 of ${LIMITS.facebookCaption} characters`)).toBeVisible();
  await expect(form.getByText(/Will be sent:/)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const steps = page.getByRole('list', { name: 'Where this post is' }).getByRole('listitem');
  await expect(steps).toHaveCount(4);
  const ys = await steps.evaluateAll((items) => items.map((el) => el.getBoundingClientRect().y));
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(4);
});

test('Calendar returns to Today and New post shows the file picker', async ({ page }) => {
  const user = await seedUser(1, 0);
  seeded.push(user);
  const brand = user.member[0];
  if (!brand) throw new Error('no brand seeded');
  await logIn(page, user);
  await page.goto(`/w/${brand.slug}/calendar?week=2020-01-06`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByText(/^Today ·/)).toBeVisible();
  await page.goto(`/w/${brand.slug}/calendar?month=2020-01`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('link', { name: 'Month' })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('link', { name: 'Today' })).toHaveCount(0);

  await page.goto(`/w/${brand.slug}/new`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Choose files')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add campaigns in Settings' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Instagram' })).toBeChecked();
});

test('an approver can send a post back with a note', async ({ browser }) => {
  const creator = await seedUser(1, 0);
  seeded.push(creator);
  const brand = creator.member[0];
  if (!brand) throw new Error('no brand seeded');
  const approver = await seedMember(brand, 'approver');
  seeded.push(approver);

  const maker = await (await browser.newContext()).newPage();
  await logIn(maker, creator);
  await newPost(maker, brand.slug);
  await maker.getByLabel('Instagram caption').fill('First try');
  await maker.getByLabel('Facebook caption').fill('First try');
  await maker.getByRole('button', { name: 'Send for approval' }).click();
  await expect(maker.getByText('Sent for approval.')).toBeVisible();

  const checker = await (await browser.newContext()).newPage();
  await logIn(checker, approver);
  await checker.goto(maker.url(), { waitUntil: 'domcontentloaded' });
  await checker.getByRole('button', { name: 'Send back to creator' }).click();
  await checker.getByLabel('What should change?').fill('Mention the weekend');
  await checker.getByRole('button', { name: 'Send back to creator' }).click();

  await maker.reload({ waitUntil: 'domcontentloaded' });
  await expect(maker.getByText('Mention the weekend')).toBeVisible();
});

test('brand voice and campaigns are saved in Settings', async ({ page }) => {
  const user = await seedUser(1, 0);
  seeded.push(user);
  const brand = user.member[0];
  if (!brand) throw new Error('no brand seeded');
  const admin = await seedMember(brand, 'admin');
  seeded.push(admin);

  await logIn(page, admin);
  await page.goto(`/w/${brand.slug}/settings`, { waitUntil: 'domcontentloaded' });
  const voice = page.getByRole('region', { name: 'Brand voice' });
  await voice.getByLabel('How this brand sounds').fill('Friendly and short');
  await voice.getByRole('button', { name: 'Save brand voice' }).click();
  await expect(voice.getByText('Saved.')).toBeVisible();

  const campaigns = page.getByRole('region', { name: 'Campaigns' });
  await campaigns.getByRole('button', { name: 'New campaign' }).click();
  await campaigns.getByLabel('Campaign name').fill('Weekend offer');
  await campaigns.getByRole('button', { name: 'Save campaign' }).click();
  await expect(campaigns.getByText('Weekend offer')).toBeVisible();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(voice.getByLabel('How this brand sounds')).toHaveValue('Friendly and short');
  await page.goto(`/w/${brand.slug}/new`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('link', { name: 'Add campaigns in Settings' })).toHaveAttribute(
    'href',
    `/w/${brand.slug}/settings#campaigns`,
  );
  await page.getByRole('combobox', { name: 'Campaign' }).click();
  await expect(page.getByRole('option', { name: 'Weekend offer' })).toBeVisible();
});
