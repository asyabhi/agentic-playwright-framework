import { test, expect } from '../../../src/fixtures/fullstack';

test.describe('Sign in', { tag: '@ui' }, () => {
  test.use({ storageState: { cookies: [], origins: [] } }); // start signed out

  test('a new user can sign in and out', { tag: '@smoke' }, async ({ page, shop, user }) => {
    await shop.login.open();
    await shop.login.login(user.username, user.password);
    await expect(shop.catalog.heading).toBeVisible();
    await expect(shop.header.whoami).toHaveText(`Signed in as ${user.username}`);
    await shop.header.logout();
    await expect(page).toHaveURL(/#\/login$/);
    await page.goto('/#/cart');
    await expect(page).toHaveURL(/#\/login$/); // session really ended
  });

  const failures = [
    { name: 'wrong password', username: 'standard_user', password: 'nope-nope', message: 'Invalid username or password' },
    { name: 'unknown user', username: 'ghost_user', password: 'Secret123!', message: 'Invalid username or password' },
    { name: 'locked account', username: 'locked_user', password: 'Secret123!', message: 'This account is locked' },
    { name: 'empty form', username: '', password: '', message: 'username must be' },
  ];
  for (const f of failures) {
    test(`rejects ${f.name}`, async ({ page, shop }) => {
      await shop.login.open();
      await shop.login.login(f.username, f.password);
      await expect(shop.login.error).toContainText(f.message);
      await expect(page).toHaveURL(/#\/login$/);
    });
  }

  test('protected pages redirect to sign in', async ({ page }) => {
    await page.goto('/#/orders');
    await expect(page).toHaveURL(/#\/login$/);
  });
});
