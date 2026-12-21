import { test, expect, type Page } from '@playwright/test';
import { latoFontCss } from './fonts';

// Visual regression for the Personal-Site pages.  Baselines are committed
// under ./visual.spec.ts-snapshots and compared on every CI run.  Dynamic
// regions are masked, never snapshotted raw: the activity feed varies with
// the live digest API, and the media section embeds third-party iframes
// (Sketchfab, YouTube) whose content is outside our control.
const DIGEST_URL = 'https://simple-with-us.github.io/AI-Fleet-Coordinator/digest.md';

// The fleet digest is a live network fetch: abort it so the activity feed
// always renders its deterministic fallback, in CI and locally alike.
// (The section is masked regardless; this keeps page height stable too.)
// Must be called before page.goto().
async function blockDigest(page: Page) {
  await page.route(DIGEST_URL, (route) => route.abort());
}

// Lato from Google Fonts renders with different metrics depending on network
// conditions.  Block the CDN and inject our bundled Lato (identical files in
// CI and locally) so text wrapping is deterministic.  Must be called before
// page.goto(); call injectLato() after navigation to apply it.
async function blockWebFonts(page: Page) {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
}

async function injectLato(page: Page) {
  await page.addStyleTag({ content: latoFontCss() });
  await page.evaluate(() => document.fonts.ready);
}

async function settlePage(page: Page) {
  // Only settle images that can contribute to the full-page screenshot.
  // Closed native disclosures and desktop-hidden mobile menus keep their
  // lazy icons in the DOM, but those icons never need to load for this view.
  const images = page.locator(
    'img:visible:not(details:not([open]) > :not(summary) img):not(details:not([open]) > img)',
  );
  await images.evaluateAll((nodes) => {
    for (const node of nodes) (node as HTMLImageElement).loading = 'eager';
  });
  await expect
    .poll(
      () =>
        images.evaluateAll((nodes) =>
          nodes.flatMap((node) => {
            const img = node as HTMLImageElement;
            return img.complete && img.naturalWidth > 0 ? [] : [img.currentSrc || img.src];
          }),
        ),
      { timeout: 20000, message: 'Rendered images still pending or broken' },
    )
    .toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
}

test.describe('visual', () => {
  test('homepage', async ({ page }) => {
    await blockDigest(page);
    await blockWebFonts(page);
    await page.goto('/');
    await injectLato(page);
    await page.waitForLoadState('networkidle');
    await page.waitForLoadState('networkidle');
    await settlePage(page);
    await expect(page).toHaveScreenshot('homepage.png', {
      fullPage: true,
      animations: 'disabled',
      timeout: 15000,
      // Bundled Lato ensures identical glyph shapes, but FreeType versions
      // differ in subpixel anti-aliasing.  Tolerate small per-pixel color
      // differences and up to 2% differing pixels.
      threshold: 0.4,
      maxDiffPixelRatio: 0.02,
      mask: [page.locator('#activity'), page.locator('#media')],
    });
  });

  test('terms of service', async ({ page }) => {
    await blockWebFonts(page);
    await page.goto('/terms-of-service');
    await injectLato(page);
    await page.waitForLoadState('networkidle');
    await settlePage(page);
    await expect(page).toHaveScreenshot('terms-of-service.png', {
      fullPage: true,
      animations: 'disabled',
      timeout: 15000,
      // Same anti-aliasing tolerance as the homepage test.
      threshold: 0.4,
      maxDiffPixelRatio: 0.02,
    });
  });

  test('admin settings (signed out)', async ({ page }) => {
    // The admin console gates on the signed-in owner; signed-out visitors see
    // the sign-in card.  That state is fully deterministic (no session, no
    // settings fetch), so it is safe to snapshot.
    await blockWebFonts(page);
    await page.goto('/admin/settings');
    await injectLato(page);
    await page.waitForLoadState('networkidle');
    await page.waitForLoadState('networkidle');
    // The SignedOut gate renders only after the session check resolves.
    await page
      .getByRole('heading', { name: 'Admin Settings' })
      .waitFor({ timeout: 15000 });
    await expect(page).toHaveScreenshot('admin-settings-signed-out.png', {
      animations: 'disabled',
      timeout: 15000,
      // Same anti-aliasing tolerance as the homepage test.
      threshold: 0.4,
      maxDiffPixelRatio: 0.02,
    });
  });
});
