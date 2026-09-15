import { agenticTest as test, expect } from '../../src/fixtures';
import { USERS } from '../../pages/saucedemo';

/**
 * Natural-language steps: an agent drives the SAME tab through Playwright MCP,
 * while normal Playwright assertions still guard the outcome.
 */
test.describe('Sauce Demo in plain English', () => {
  test.beforeEach(async ({ page, ai }) => {
    ai.setContext(
      `Site: Swag Labs demo shop. Credentials: username "${USERS.standard.username}", password "${USERS.standard.password}".`,
    );
    await page.goto('/');
  });

  test('login, add two items, and check the cart', async ({ page, ai }) => {
    await ai.step('Log in with the standard user credentials');
    await expect(page).toHaveURL(/inventory\.html/); // deterministic guard rail

    await ai.step('Add the "Sauce Labs Backpack" and the "Sauce Labs Bike Light" to the cart');
    await expect(page.getByTestId('shopping-cart-badge')).toHaveText('2');

    await ai.step('Open the shopping cart');
    await ai.expect('The cart lists exactly two products: Sauce Labs Backpack and Sauce Labs Bike Light');
  });

  test('checkout total is shown with tax', async ({ page, ai }) => {
    await ai.step(
      'Log in, add the cheapest product to the cart, and go to the checkout overview entering any name and postal code 2196',
    );
    await expect(page).toHaveURL(/checkout-step-two\.html/);

    const total = await ai.query('What is the order Total (including tax), as shown on the page?');
    expect(total).toMatch(/\$\d+\.\d{2}/);
    await ai.expect('A tax line is shown and the total is greater than the item total');
  });
});
