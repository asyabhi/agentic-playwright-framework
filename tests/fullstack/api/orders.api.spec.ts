import { test, expect } from '../../../src/fixtures/fullstack';
import { ErrorBody } from '../../../src/api/schemas';
import { build } from '../../../src/data/factories';

const VAT = 0.15;

test.describe('Cart and orders API', { tag: '@api' }, () => {
  test('protected endpoints require authentication', async ({ api }) => {
    for (const path of ['/cart', '/orders', '/me']) {
      await api.get(path, { expectStatus: 401, schema: ErrorBody });
    }
    await api.post('/orders', { body: build.checkout(), expectStatus: 401 });
  });

  test(
    'places an order: totals, stock and cart are consistent in API and DB',
    { tag: '@smoke' },
    async ({ userApi, user, db, makeProduct }) => {
      // Test-owned products: stock assertions cannot race with parallel tests.
      const backpack = await makeProduct({ stock: 5 });
      const bottle = await makeProduct({ stock: 3, priceCents: 12_345 });

      await userApi.addToCart(backpack.id, 2);
      const cart = await userApi.addToCart(bottle.id, 1);
      const subtotal = backpack.priceCents * 2 + bottle.priceCents;
      expect(cart).toMatchObject({ itemCount: 3, subtotalCents: subtotal, vatCents: Math.round(subtotal * VAT) });
      expect(cart.totalCents).toBe(cart.subtotalCents + cart.vatCents);

      const details = build.checkout();
      const order = await userApi.placeOrder(details);
      expect(order).toMatchObject({ status: 'PLACED', customer: details, totalCents: cart.totalCents });

      // Database is the source of truth.
      const row = await db.orderById(order.id);
      expect(row).toMatchObject({ user_id: user.id, total_cents: cart.totalCents, postal_code: details.postalCode });
      expect(await db.orderItems(order.id)).toEqual([
        { product_id: backpack.id, quantity: 2, unit_price_cents: backpack.priceCents },
        { product_id: bottle.id, quantity: 1, unit_price_cents: bottle.priceCents },
      ]);
      expect(await db.stockOf(backpack.sku)).toBe(3);
      expect(await db.stockOf(bottle.sku)).toBe(2);
      expect(await db.cartCount(user.id)).toBe(0);

      // And the order is readable back through the API.
      expect(await userApi.order(order.id)).toEqual(order);
    },
  );

  test('cannot add an out-of-stock product', async ({ userApi }) => {
    const cap = await userApi.productBySku('CAP-005');
    expect(cap.stock).toBe(0);
    const res = await userApi.post('/cart/items', {
      body: { productId: cap.id, quantity: 1 },
      expectStatus: 409,
      schema: ErrorBody,
    });
    expect(res.body.error).toBe('Not enough stock');
  });

  test('cannot order with an empty cart', async ({ userApi, user, db }) => {
    await userApi.post('/orders', { body: build.checkout(), expectStatus: 409, schema: ErrorBody });
    expect(await db.ordersFor(user.id)).toBe(0);
  });

  test('cannot add more than the available stock', async ({ userApi, makeProduct }) => {
    const scarce = await makeProduct({ stock: 2 });
    await userApi.addToCart(scarce.id, 2);
    await userApi.post('/cart/items', { body: { productId: scarce.id, quantity: 1 }, expectStatus: 409 });
  });

  test("users cannot read each other's orders", async ({ userApi, api, makeProduct }) => {
    const other = build.user();
    await api.createUser(other);
    await api.login(other);
    const item = await makeProduct();
    await api.addToCart(item.id);
    const theirs = await api.placeOrder(build.checkout());
    await userApi.get(`/orders/${theirs.id}`, { expectStatus: 404 });
  });

  // Data-driven validation matrix.
  const invalid: Array<[string, Record<string, unknown>, RegExp]> = [
    ['missing first name', { firstName: '' }, /firstName/],
    ['long last name', { lastName: 'x'.repeat(51) }, /lastName/],
    ['letters in postal code', { postalCode: 'ABCD' }, /postal code/],
    ['5-digit postal code', { postalCode: '21960' }, /postal code/],
    ['numeric first name', { firstName: 42 }, /firstName/],
  ];
  for (const [name, patch, message] of invalid) {
    test(`rejects checkout with ${name}`, async ({ userApi }) => {
      const bag = await userApi.productBySku('BAG-001');
      await userApi.addToCart(bag.id);
      const res = await userApi.post('/orders', {
        body: { ...build.checkout(), ...patch },
        expectStatus: 400,
        schema: ErrorBody,
      });
      expect(res.body.error).toMatch(message);
    });
  }

  test('quantity validation', async ({ userApi }) => {
    const bag = await userApi.productBySku('BAG-001');
    for (const quantity of [0, -1, 1.5, 100, '2']) {
      await userApi.post('/cart/items', { body: { productId: bag.id, quantity }, expectStatus: 400 });
    }
  });
});
