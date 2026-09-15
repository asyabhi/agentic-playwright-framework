import type { Page } from '@playwright/test';
import { test as base, agenticTest as agenticBase, expect } from './index';
import { loadProfile, type Profile } from '../config/profile';
import { ShopApi } from '../api/shop-api';
import type { ProductT } from '../api/schemas';
import { connectDb, type DbClient } from '../db/db-client';
import { ShopDb } from '../db/shop-db';
import { build, seedFaker, type BuiltUser } from '../data/factories';
import { checkA11y, type A11yOptions } from '../checks/a11y';
import { shopPages, type ShopPages } from '../../pages/shop';

type WorkerFixtures = {
  profile: Profile;
  dbConnection: DbClient | undefined;
};

type TestFixtures = {
  /** Reproducible faker seed per test (auto). */
  fakerSeed: number;
  /** Anonymous API client. */
  api: ShopApi;
  /** Verified DB access; skips the test when the environment has no DB access. */
  db: ShopDb;
  /** A brand-new user, created for this test and deleted afterwards. */
  user: BuiltUser & { id: number };
  /** Create products owned by this test (isolated stock). */
  makeProduct: (overrides?: Parameters<typeof build.product>[0]) => Promise<ProductT>;
  /** API client logged in as `user`. */
  userApi: ShopApi;
  /** Browser page already signed in as `user` (login done via API, not the UI). */
  userPage: Page;
  /** Page objects bound to `page`. */
  shop: ShopPages;
  a11y: (page: Page, opts?: A11yOptions) => Promise<unknown>;
};

const fullstackFixtures = {
  profile: [async ({}, use) => use(loadProfile()), { scope: 'worker' }],

  dbConnection: [
    async ({ profile }, use) => {
      const conn = profile.dbUrl ? await connectDb(profile.dbUrl) : undefined;
      await use(conn);
      await conn?.close();
    },
    { scope: 'worker' },
  ],

  fakerSeed: [
    async ({}, use, testInfo) => {
      const seed = seedFaker(testInfo.testId);
      testInfo.annotations.push({ type: 'faker-seed', description: String(seed) });
      await use(seed);
    },
    { auto: true },
  ],

  api: async ({ profile }, use, testInfo) => {
    const api = await ShopApi.create(profile.apiUrl, testInfo);
    await use(api);
    if (testInfo.status !== testInfo.expectedStatus) await api.attachLog('api-exchanges (anonymous)');
    await api.dispose();
  },

  db: async ({ dbConnection }, use, testInfo) => {
    testInfo.skip(!dbConnection, 'No database access in this environment');
    await use(new ShopDb(dbConnection!));
  },

  user: async ({ api, profile, dbConnection }, use, testInfo) => {
    testInfo.skip(!profile.testHooks, 'Environment has no test hooks to create users');
    const data = build.user();
    const created = await api.createUser(data);
    await use({ ...data, id: created.id });
    // Clean up through the DB when we can; otherwise the user is left for the env's own reset.
    if (dbConnection) await new ShopDb(dbConnection).deleteUser(created.id);
  },

  makeProduct: async ({ api, profile }, use, testInfo) => {
    testInfo.skip(!profile.testHooks, 'Environment has no test hooks to create products');
    await use((overrides) => api.createProduct(build.product(overrides)));
  },

  userApi: async ({ profile, user }, use, testInfo) => {
    const api = await ShopApi.create(profile.apiUrl, testInfo);
    await api.login(user);
    await use(api);
    if (testInfo.status !== testInfo.expectedStatus) await api.attachLog(`api-exchanges (${user.username})`);
    await api.dispose();
  },

  userPage: async ({ page, user, profile }, use) => {
    // page.request shares the browser context's cookie jar, so this signs the browser in.
    const res = await page.request.post(`${profile.apiUrl}/auth/login`, {
      data: { username: user.username, password: user.password },
    });
    expect(res.status(), 'API login for userPage').toBe(200);
    await use(page);
  },

  shop: async ({ page, healer }, use) => use(shopPages(page, healer)),

  a11y: async ({}, use, testInfo) => use((page, opts) => checkA11y(page, testInfo, opts)),
} satisfies Parameters<typeof base.extend<TestFixtures, WorkerFixtures>>[0];

/** Full-stack test: UI + API + DB + data fixtures, with self-healing and LLM usage tracking. */
export const test = base.extend<TestFixtures, WorkerFixtures>(fullstackFixtures);

/** Same fixtures plus `ai` (natural-language steps through Playwright MCP). */
export const agenticTest = agenticBase.extend<TestFixtures, WorkerFixtures>(fullstackFixtures);

export { expect };
