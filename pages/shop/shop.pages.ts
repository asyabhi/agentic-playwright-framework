import { expect, type Page } from '@playwright/test';
import { BasePage } from '../base.page';
import type { SelfHealer } from '../../src/healing/self-healing';

/** Parses "R 1234.50" into cents. */
export const zarToCents = (text: string) => Math.round(Number(text.replace(/[^\d.]/g, '')) * 100);
export const centsToZar = (cents: number) => `R ${(cents / 100).toFixed(2)}`;

export class Header extends BasePage {
  readonly cartBadge = this.page.getByTestId('cart-badge');
  readonly whoami = this.page.getByTestId('whoami');

  async openCart() {
    await this.page.getByTestId('cart-link').click();
  }
  async openOrders() {
    await this.page.getByTestId('orders-link').click();
  }
  async logout() {
    await this.page.getByTestId('logout').click();
  }
  async expectCartCount(n: number) {
    await expect(this.cartBadge).toHaveText(String(n));
  }
}

export class LoginPage extends BasePage {
  readonly error = this.page.getByTestId('login-error');

  async open() {
    await this.page.goto('/#/login');
  }
  async login(username: string, password: string) {
    await (
      await this.el({ key: 'Shop.Login.username', description: 'Username field', selector: '[data-test="username"]' })
    ).fill(username);
    await (
      await this.el({ key: 'Shop.Login.password', description: 'Password field', selector: '[data-test="password"]' })
    ).fill(password);
    await (
      await this.el({ key: 'Shop.Login.submit', description: 'Sign in button', selector: '[data-test="login-button"]' })
    ).click();
  }
}

export class CatalogPage extends BasePage {
  readonly heading = this.page.getByRole('heading', { name: 'Products' });
  readonly items = this.page.getByTestId('product');

  async open() {
    await this.page.goto('/#/products');
    await expect(this.heading).toBeVisible();
  }
  item(sku: string) {
    return this.page.locator(`[data-test="product"][data-sku="${sku}"]`);
  }
  async add(sku: string, times = 1) {
    const button = await this.el({
      key: `Shop.Catalog.add.${sku}`,
      description: `"Add to cart" button of product ${sku}`,
      selector: `[data-test="add-${sku}"]`,
    });
    for (let i = 0; i < times; i++) {
      const done = this.page.waitForResponse((r) => r.url().endsWith('/api/cart') && r.request().method() === 'GET');
      await button.click();
      await done;
    }
  }
  async sortBy(value: 'name' | 'price_asc' | 'price_desc') {
    const reload = this.page.waitForResponse((r) => r.url().includes(`/api/products?sort=${value}`));
    await this.page.getByLabel('Sort by').selectOption(value);
    await reload;
  }
  async prices(): Promise<number[]> {
    return (await this.page.getByTestId('product-price').allTextContents()).map(zarToCents);
  }
}

export class CartPage extends BasePage {
  readonly rows = this.page.getByTestId('cart-row');
  readonly total = this.page.getByTestId('total');

  async open() {
    await this.page.goto('/#/cart');
  }
  async remove(productName: string) {
    await this.page.getByRole('button', { name: `Remove ${productName}` }).click();
  }
  async checkout() {
    await this.page.getByTestId('checkout').click();
  }
}

export class CheckoutPage extends BasePage {
  readonly error = this.page.getByTestId('checkout-error');

  async fill(d: { firstName: string; lastName: string; postalCode: string }) {
    await this.page.getByLabel('First name').fill(d.firstName);
    await this.page.getByLabel('Last name').fill(d.lastName);
    await this.page.getByLabel('Postal code').fill(d.postalCode);
  }
  async placeOrder(): Promise<number | undefined> {
    const response = this.page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
    await this.page.getByTestId('place-order').click();
    const res = await response;
    return res.ok() ? ((await res.json()) as { id: number }).id : undefined;
  }
}

export class OrderPage extends BasePage {
  readonly confirmation = this.page.getByTestId('order-confirmation');
  readonly orderId = this.page.getByTestId('order-id');
  readonly total = this.page.getByTestId('total');
}

export function shopPages(page: Page, healer?: SelfHealer) {
  return {
    header: new Header(page, healer),
    login: new LoginPage(page, healer),
    catalog: new CatalogPage(page, healer),
    cart: new CartPage(page, healer),
    checkout: new CheckoutPage(page, healer),
    order: new OrderPage(page, healer),
  };
}
export type ShopPages = ReturnType<typeof shopPages>;
