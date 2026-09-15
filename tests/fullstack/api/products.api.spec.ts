import { test, expect } from '../../../src/fixtures/fullstack';
import { ErrorBody, Product } from '../../../src/api/schemas';

test.describe('Products API', { tag: '@api' }, () => {
  test('lists products that satisfy the contract', { tag: '@smoke' }, async ({ api }) => {
    const products = await api.products(); // validated against ProductList
    expect(products.length).toBeGreaterThanOrEqual(5);
    expect(new Set(products.map((p) => p.sku)).size).toBe(products.length);
  });

  for (const [sort, compare] of [
    ['price_asc', (a: number, b: number) => a - b],
    ['price_desc', (a: number, b: number) => b - a],
  ] as const) {
    test(`sorts by ${sort}`, async ({ api }) => {
      const prices = (await api.products(sort)).map((p) => p.priceCents);
      expect(prices).toEqual([...prices].sort(compare));
    });
  }

  test('rejects an unknown sort with 400', async ({ api }) => {
    const res = await api.get('/products', {
      query: { sort: 'price; DROP TABLE products' },
      expectStatus: 400,
      schema: ErrorBody,
    });
    expect(res.body.error).toContain('sort must be one of');
  });

  test('gets one product, and 404s for a missing one', async ({ api }) => {
    const first = (await api.products())[0];
    const one = await api.get(`/products/${first.id}`, { schema: Product });
    expect(one.body).toEqual(first);
    await api.get('/products/999999', { expectStatus: 404, schema: ErrorBody });
  });

  test('API reads match the database', async ({ api, db, makeProduct }) => {
    const created = await makeProduct({ stock: 7 });
    const listed = (await api.products()).find((p) => p.sku === created.sku);
    expect(listed).toEqual(created);
    expect(await db.stockOf(created.sku)).toBe(7);
  });
});
