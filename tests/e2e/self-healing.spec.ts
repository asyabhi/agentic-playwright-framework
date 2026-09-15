import { test, expect } from '../../src/fixtures';
import { LoginPage, USERS } from '../../pages/saucedemo';
import { llmAvailable } from '../../src/config/env';

/**
 * Demonstrates healing against the live site: the selectors below are deliberately
 * out of date. With an API key the healer finds the real elements and annotates the test.
 */
test.describe('self-healing locators (live)', () => {
  test.skip(!llmAvailable(), 'Needs ANTHROPIC_API_KEY');

  test('heals renamed selectors on the login form', async ({ page, healer }, testInfo) => {
    await new LoginPage(page).open();

    await (
      await healer.resolve({ key: 'Demo.username', description: 'Username input on the login form', selector: '#user-name-old' })
    ).fill(USERS.standard.username);
    await (
      await healer.resolve({ key: 'Demo.password', description: 'Password input on the login form', selector: '#pwd' })
    ).fill(USERS.standard.password);
    await (
      await healer.resolve({ key: 'Demo.login', description: 'The Login submit button', selector: 'button.btn-login-legacy' })
    ).click();

    await expect(page).toHaveURL(/inventory\.html/);
    const healed = testInfo.annotations.filter((a) => a.type === 'self-healed');
    expect(healed.length).toBeGreaterThanOrEqual(3);
  });
});
