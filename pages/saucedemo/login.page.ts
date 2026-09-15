import { expect } from '@playwright/test';
import { BasePage } from '../base.page';

export const USERS = {
  standard: { username: process.env.SAUCE_USER ?? 'standard_user', password: process.env.SAUCE_PASSWORD ?? 'secret_sauce' },
  lockedOut: { username: 'locked_out_user', password: process.env.SAUCE_PASSWORD ?? 'secret_sauce' },
};

export class LoginPage extends BasePage {
  async open() {
    await this.page.goto('/');
  }

  async login(username: string, password: string) {
    await (
      await this.el({ key: 'Login.username', description: 'Username text field', selector: '[data-test="username"]' })
    ).fill(username);
    await (
      await this.el({ key: 'Login.password', description: 'Password text field', selector: '[data-test="password"]' })
    ).fill(password);
    await (
      await this.el({ key: 'Login.submit', description: 'Login submit button', selector: '[data-test="login-button"]' })
    ).click();
  }

  async expectError(text: string | RegExp) {
    await expect(this.page.getByTestId('error')).toContainText(text);
  }
}
