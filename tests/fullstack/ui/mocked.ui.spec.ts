import { test, expect } from '../../../src/fixtures/fullstack';
import { failNetwork, mockApi, patchJson } from '../../../src/mocks/network';
import type { ProductT } from '../../../src/api/schemas';

// UI behaviour in states that are hard to create on a real backend.
test.describe('UI with a mocked backend', { tag: '@ui' }, () => {
  test('shows an error when the products API fails', async ({ page }) => {
    await mockApi(page, '**/api/products?*', { status: 500, json: { error: 'Catalogue service unavailable' } });
    await page.goto('/#/products');
    await expect(page.getByTestId('page-error')).toHaveText('Catalogue service unavailable');
  });

  test('renders an empty catalogue', async ({ page, shop }) => {
    await mockApi(page, '**/api/products?*', { json: [] });
    await page.goto('/#/products');
    await expect(shop.catalog.heading).toBeVisible();
    await expect(shop.catalog.items).toHaveCount(0);
  });

  test('escapes HTML coming from the API (XSS)', async ({ page, shop }) => {
    await patchJson<ProductT[]>(page, '**/api/products?*', (list) => [
      { ...list[0], name: '<img src=x onerror="window.__xss=1">Evil' },
      ...list.slice(1),
    ]);
    await page.goto('/#/products');
    await expect(shop.catalog.items.first()).toContainText('<img src=x');
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });

  test('handles a network failure when adding to cart', async ({ page, shop }) => {
    await shop.catalog.open();
    await failNetwork(page, '**/api/cart/items');
    await page.getByTestId('add-BAG-001').click();
    await expect(page.getByTestId('toast')).toBeVisible();
  });

  test('a slow backend still renders (loading tolerance)', async ({ page, shop }) => {
    await mockApi(page, '**/api/cart', {
      json: { items: [], itemCount: 0, subtotalCents: 0, vatCents: 0, totalCents: 0 },
      delayMs: 1500,
    });
    await shop.catalog.open();
    await expect(shop.header.cartBadge).toHaveText('0');
  });
});
