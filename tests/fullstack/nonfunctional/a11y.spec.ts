import { test } from '../../../src/fixtures/fullstack';

test.describe('Accessibility (WCAG 2.1 AA)', { tag: '@a11y' }, () => {
  test('sign-in page', async ({ page, a11y }) => {
    await page.context().clearCookies();
    await page.goto('/#/login');
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    await a11y(page);
  });

  test('catalog, cart and checkout', async ({ userPage: page, shop, userApi, a11y }) => {
    await shop.catalog.open();
    await a11y(page);
    await userApi.addToCart((await userApi.productBySku('BAG-001')).id);
    await page.goto('/#/cart');
    await shop.cart.rows.first().waitFor();
    await a11y(page);
    await shop.cart.checkout();
    await page.getByTestId('checkout-form').waitFor();
    await a11y(page);
  });
});
