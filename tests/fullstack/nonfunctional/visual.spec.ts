import { test, expect } from '../../../src/fixtures/fullstack';

/**
 * Visual regression. Baselines depend on OS + browser build, so they are only
 * created and compared in the pinned CI container: run with VISUAL=1.
 * Update with: VISUAL=1 npx playwright test --project=visual --update-snapshots
 */
test.describe('Visual', { tag: '@visual' }, () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test('sign-in page', async ({ page }) => {
    await page.context().clearCookies();
    await page.goto('/#/login');
    await expect(page).toHaveScreenshot('login.png', { fullPage: true });
  });

  test('catalog', async ({ userPage: page, shop }) => {
    await shop.catalog.open();
    // The signed-in username changes each run, so mask it.
    await expect(page).toHaveScreenshot('catalog.png', { fullPage: true, mask: [shop.header.whoami] });
  });
});
