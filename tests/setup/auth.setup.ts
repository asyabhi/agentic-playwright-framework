import { test as setup, expect } from '@playwright/test';
import { loadProfile } from '../../src/config/profile';

export const STANDARD_USER_STATE = '.auth/standard-user.json';

/**
 * Logs the shared read-only account in once via the API and saves the session,
 * so UI projects start signed in. Tests that change data use the `user` fixture instead.
 */
setup('authenticate standard user', async ({ request }) => {
  const profile = loadProfile();
  const res = await request.post(`${profile.apiUrl}/auth/login`, {
    data: {
      username: process.env.SHOP_STANDARD_USER ?? 'standard_user',
      password: process.env.SHOP_STANDARD_PASSWORD ?? 'Secret123!',
    },
  });
  expect(res.status()).toBe(200);
  await request.storageState({ path: STANDARD_USER_STATE });
});
