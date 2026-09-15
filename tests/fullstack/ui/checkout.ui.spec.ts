import { test, expect } from '../../../src/fixtures/fullstack';
import { build } from '../../../src/data/factories';
import { centsToZar } from '../../../pages/shop';

test.describe('Checkout journey (UI -> API -> DB)', { tag: '@ui' }, () => {
  test(
    'a new customer buys two products',
    { tag: ['@smoke', '@critical'] },
    async ({ userPage: page, shop, user, userApi, db, makeProduct }) => {
      const details = build.checkout();
      const [first, second] = [await makeProduct(), await makeProduct()];

      await test.step('add products in the UI', async () => {
        await shop.catalog.open();
        await expect(shop.header.whoami).toHaveText(`Signed in as ${user.username}`);
        await shop.catalog.add(first.sku);
        await shop.catalog.add(second.sku);
        await shop.header.expectCartCount(2);
      });

      // Backend agrees with what the UI shows.
      const cart = await userApi.cart();
      expect(cart.items.map((i) => i.product.sku)).toEqual([first.sku, second.sku]);

      await test.step('review cart and check out', async () => {
        await shop.header.openCart();
        await expect(shop.cart.rows).toHaveCount(2);
        await expect(shop.cart.total).toHaveText(centsToZar(cart.totalCents));
        await shop.cart.checkout();
        await shop.checkout.fill(details);
      });

      const orderId = await test.step('place order', () => shop.checkout.placeOrder());

      expect(orderId).toBeDefined();

      await test.step('confirmation is shown', async () => {
        await expect(page).toHaveURL(new RegExp(`#/orders/${orderId}$`));
        await expect(shop.order.confirmation).toHaveText(`Thank you, ${details.firstName}!`);
        await expect(shop.order.orderId).toHaveText(`#${orderId}`);
        await expect(shop.order.total).toHaveText(centsToZar(cart.totalCents));
      });

      await test.step('order persisted correctly', async () => {
        const row = await db.orderById(orderId!);
        expect(row).toMatchObject({ user_id: user.id, total_cents: cart.totalCents, status: 'PLACED' });
        expect(await db.cartCount(user.id)).toBe(0);
        expect(await db.stockOf(first.sku)).toBe(first.stock - 1);
      });

      await shop.header.expectCartCount(0);
    },
  );

  test('shows the server validation message for a bad postal code', async ({ userPage, shop, userApi, user, db }) => {
    const bag = await userApi.productBySku('BAG-001');
    await userApi.addToCart(bag.id); // arrange through the API: fast and deterministic
    await userPage.goto('/#/checkout');
    await shop.checkout.fill(build.checkout({ postalCode: '12' }));
    expect(await shop.checkout.placeOrder()).toBeUndefined();
    await expect(shop.checkout.error).toContainText('postalCode');
    expect(await db.ordersFor(user.id)).toBe(0);
  });

  test('removing an item updates cart and backend', async ({ userPage, shop, userApi, user, db }) => {
    for (const sku of ['BAG-001', 'BOT-003']) await userApi.addToCart((await userApi.productBySku(sku)).id);
    await userPage.goto('/#/cart');
    await shop.cart.remove('Travel Backpack');
    await expect(shop.cart.rows).toHaveCount(1);
    await shop.header.expectCartCount(1);
    expect(await db.cartCount(user.id)).toBe(1);
  });
});
