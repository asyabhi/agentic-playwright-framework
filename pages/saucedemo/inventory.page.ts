import { expect } from '@playwright/test';
import { BasePage } from '../base.page';

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export class InventoryPage extends BasePage {
  async expectLoaded() {
    await expect(this.page).toHaveURL(/inventory\.html/);
    await expect(this.page.getByTestId('title')).toHaveText('Products');
  }

  async addToCart(productName: string) {
    const button = await this.el({
      key: `Inventory.addToCart.${slug(productName)}`,
      description: `"Add to cart" button for the product "${productName}"`,
      selector: `[data-test="add-to-cart-${slug(productName)}"]`,
    });
    await button.click();
  }

  async expectCartCount(count: number) {
    const badge = this.page.getByTestId('shopping-cart-badge');
    if (count === 0) await expect(badge).toHaveCount(0);
    else await expect(badge).toHaveText(String(count));
  }

  async openCart() {
    await this.page.getByTestId('shopping-cart-link').click();
  }

  async sortBy(option: 'az' | 'za' | 'lohi' | 'hilo') {
    await this.page.getByTestId('product-sort-container').selectOption(option);
  }

  async prices(): Promise<number[]> {
    const texts = await this.page.getByTestId('inventory-item-price').allTextContents();
    return texts.map((t) => Number(t.replace('$', '')));
  }
}
