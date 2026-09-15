import { test, expect } from '../../src/fixtures';
import { CheckoutPage, InventoryPage, LoginPage, USERS } from '../../pages/saucedemo';

test.describe('Sauce Demo - purchase journey', () => {
  test.beforeEach(async ({ page, healer }) => {
    const login = new LoginPage(page, healer);
    await login.open();
    await login.login(USERS.standard.username, USERS.standard.password);
    await new InventoryPage(page, healer).expectLoaded();
  });

  test('buys a backpack end to end', async ({ page, healer }) => {
    const inventory = new InventoryPage(page, healer);
    const checkout = new CheckoutPage(page, healer);

    await test.step('add product to cart', async () => {
      await inventory.addToCart('Sauce Labs Backpack');
      await inventory.expectCartCount(1);
    });

    await test.step('checkout', async () => {
      await inventory.openCart();
      await expect(page.getByTestId('inventory-item-name')).toHaveText(['Sauce Labs Backpack']);
      await checkout.startFromCart();
      await checkout.fillInformation('Abhi', 'Tester', '2196');
      await expect(page.getByTestId('subtotal-label')).toContainText('$29.99');
      await checkout.finish();
      await checkout.expectComplete();
    });
  });

  test('sorts products by price, low to high', async ({ page, healer }) => {
    const inventory = new InventoryPage(page, healer);
    await inventory.sortBy('lohi');
    const prices = await inventory.prices();
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });
});

test('locked out user sees an error', async ({ page, healer }) => {
  const login = new LoginPage(page, healer);
  await login.open();
  await login.login(USERS.lockedOut.username, USERS.lockedOut.password);
  await login.expectError('Sorry, this user has been locked out.');
});
