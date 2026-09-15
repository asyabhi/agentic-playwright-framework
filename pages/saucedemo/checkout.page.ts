import { expect } from '@playwright/test';
import { BasePage } from '../base.page';

export class CheckoutPage extends BasePage {
  async startFromCart() {
    await this.page.getByTestId('checkout').click();
  }

  async fillInformation(first: string, last: string, postalCode: string) {
    await this.page.getByTestId('firstName').fill(first);
    await this.page.getByTestId('lastName').fill(last);
    await this.page.getByTestId('postalCode').fill(postalCode);
    await this.page.getByTestId('continue').click();
  }

  async finish() {
    await this.page.getByTestId('finish').click();
  }

  async expectComplete() {
    await expect(this.page.getByTestId('complete-header')).toHaveText('Thank you for your order!');
  }
}
