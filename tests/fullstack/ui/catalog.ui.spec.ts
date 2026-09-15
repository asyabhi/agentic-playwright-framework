import { test, expect } from '../../../src/fixtures/fullstack';
import { centsToZar } from '../../../pages/shop';

// Uses the shared signed-in standard user (storageState). Read-only: never change data here.
test.describe('Catalog', { tag: '@ui' }, () => {
  test.beforeEach(async ({ shop }) => {
    await shop.catalog.open();
  });

  test('shows the catalogue with API prices', { tag: '@smoke' }, async ({ shop, api }) => {
    // Other tests add their own products in parallel, so check the seeded catalogue only.
    const products = (await api.products()).filter((p) => !p.sku.startsWith('TST-'));
    expect(products.length).toBeGreaterThanOrEqual(5);
    for (const p of products) {
      await expect(shop.catalog.item(p.sku).getByTestId('product-price')).toHaveText(centsToZar(p.priceCents));
    }
  });

  test('sorting by price works both ways', async ({ shop }) => {
    const isSorted = (xs: number[], dir: 1 | -1) => xs.every((x, i) => i === 0 || dir * (x - xs[i - 1]) >= 0);
    // The list re-renders after the API responds, so poll instead of reading once.
    await shop.catalog.sortBy('price_asc');
    await expect.poll(async () => isSorted(await shop.catalog.prices(), 1)).toBe(true);
    await shop.catalog.sortBy('price_desc');
    await expect.poll(async () => isSorted(await shop.catalog.prices(), -1)).toBe(true);
  });

  test('out-of-stock products cannot be added', async ({ shop }) => {
    const cap = shop.catalog.item('CAP-005');
    await expect(cap.getByTestId('out-of-stock')).toBeVisible();
    await expect(cap.getByRole('button', { name: /Add .* to cart/ })).toBeDisabled();
  });
});
