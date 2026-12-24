import { test, expect } from '@playwright/test';

// Fleet rollout scaffold: one smoke test. Visits /, expects HTTP 200 and a
// non-empty <title>. Expand into a real suite as the app needs it.
test('homepage smoke: HTTP 200 and non-empty title', async ({ page, request }) => {
  // The dev server compiles on first request; poll until it serves, warming
  // the server for the visual specs that run after (workers: 1).
  await expect(async () => {
    const res = await request.get('/');
    expect(res.status(), 'GET / should return HTTP 200').toBe(200);
  }).toPass({ timeout: 60000 });
  await page.goto('/');
  await expect(page, 'page should have a non-empty <title>').toHaveTitle(/.+/);
});


test('each page has its own title and address', async ({ page }) => {
  for (const [path, title, canonical] of [
    ['/', 'Jay Wedgeworth', 'https://jays.services/'],
    ['/terms-of-service', 'Terms of Service · Jay Wedgeworth', 'https://jays.services/terms-of-service'],
    ['/no-such-page', 'Page Not Found · Jay Wedgeworth', null],
  ] as const) {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    const link = page.locator('link[rel="canonical"]');
    await expect(link).toHaveCount(canonical ? 1 : 0);
    if (canonical) await expect(link).toHaveAttribute('href', canonical);
  }
});

test('Escape closes the Social menu and returns focus to its button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Social', exact: true });
  const menu = page.getByRole('menu', { name: 'Social links' });
  // The button works once the page has hydrated.
  await expect(async () => {
    await button.click();
    await expect(menu).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();

  // Focus that is somewhere else on the page stays there.
  await button.click();
  await expect(menu).toBeVisible();
  const elsewhere = page.getByRole('link', { name: 'View Activity', exact: true });
  await elsewhere.focus();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(elsewhere).toBeFocused();
});

test('the phone menu fits on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await page.locator('summary[aria-label="Site menu"]').click();
  const last = page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
});

test('the TV-Face page never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/tv-face/index.html');
  await expect(page.locator('#board tv-face')).toHaveCount(10);
  // Links that start with a slash point at pages this site does not have.
  await expect(page.locator('a[href^="/"]')).toHaveCount(0);
  // The hub's only public copy downloads a file, so its name stays plain text.
  await expect(page.getByRole('link', { name: 'SVG craft notes', exact: true })).toHaveAttribute(
    'href',
    'https://fleetlink.online/TV-Face/docs/SVG-BLOUB-NOTES.md',
  );
  await expect(page.getByText('Hub: AVATARS hub')).toBeVisible();
  await expect(page.getByRole('link', { name: 'AVATARS hub' })).toHaveCount(0);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBeLessThanOrEqual(0);
});

test('usage monitor displays each edition icon once', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#work article').filter({
    has: page.getByRole('heading', { name: 'Usage Monitor', exact: true }),
  });
  for (const [name, icon] of [['Client', 'usage-client.png'], ['Local', 'usage-local.png']]) {
    await expect(card.locator(`img[src="/app-icons/${icon}"]`)).toHaveCount(1);
    await expect(card.getByRole('link', { name: `View Usage Monitor ${name} Edition`, exact: true }).locator('img'))
      .toHaveAttribute('src', `/app-icons/${icon}`);
  }
});
