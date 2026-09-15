import { agenticTest as test, expect } from '../../src/fixtures/fullstack';
import { profile } from '../../src/config/profile';

/**
 * Full-stack agentic test: the agent shops in plain English, then the API and
 * the database confirm what really happened.
 */
test.describe('Demo shop in plain English', { tag: '@agentic' }, () => {
  test.use({ baseURL: profile.appUrl });

  test('agent places an order that the backend records', async ({ userPage: page, ai, user, userApi, db }) => {
    await page.goto('/#/products');
    ai.setContext('South African demo shop. Postal codes are 4 digits, e.g. 2196.');

    await ai.step('Add the two cheapest in-stock products to the cart, then open the cart');
    await ai.expect('The cart shows two different products and a VAT line');

    await ai.step('Check out as Thandi Nkosi with postal code 2196 and place the order');
    await expect(page).toHaveURL(/#\/orders\/\d+$/);

    const [order] = await userApi.orders();
    expect(order.customer).toEqual({ firstName: 'Thandi', lastName: 'Nkosi', postalCode: '2196' });
    expect(order.items.map((i) => i.name).sort()).toEqual(['Bike Light', 'Water Bottle']);
    expect(await db.ordersFor(user.id)).toBe(1);
  });
});
