import { test, expect } from '../../../src/fixtures/fullstack';
import { measurePage, percentile, sampleLatency } from '../../../src/checks/performance';

/**
 * Performance budgets per environment (config/environments/*.json).
 * These are smoke-level guards; use k6 or similar for real load testing.
 */
test.describe('Performance budgets', { tag: '@perf' }, () => {
  test('API p95 latency is within budget', async ({ api, profile }, testInfo) => {
    const endpoints = ['/products', '/products?sort=price_desc', '/health'];
    const report: Record<string, { p50: number; p95: number }> = {};
    for (const path of endpoints) {
      const samples = await sampleLatency(() => api.get(path), 40, 8);
      report[path] = { p50: Math.round(percentile(samples, 50)), p95: Math.round(percentile(samples, 95)) };
    }
    await testInfo.attach('api-latency', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    for (const [path, r] of Object.entries(report)) {
      expect.soft(r.p95, `${path} p95 (budget ${profile.budgets.apiP95Ms}ms)`).toBeLessThanOrEqual(profile.budgets.apiP95Ms);
    }
  });

  test('catalog page loads within budget', async ({ userPage: page, profile }, testInfo) => {
    await page.goto('/#/products');
    await page.getByTestId('product').first().waitFor();
    const t = await measurePage(page);
    await testInfo.attach('page-timings', { body: JSON.stringify(t, null, 2), contentType: 'application/json' });
    expect.soft(t.loadMs).toBeLessThanOrEqual(profile.budgets.pageLoadMs);
    // LCP is Chromium-only; other engines report null and are judged on load time alone.
    expect.soft(t.lcpMs ?? 0, 'LCP').toBeLessThanOrEqual(profile.budgets.pageLoadMs);
    expect.soft(t.transferKb, 'page weight').toBeLessThanOrEqual(500);
  });

  test('checkout handles concurrent orders without overselling', async ({ api, db, profile, makeProduct }) => {
    const jacket = await makeProduct({ stock: 3 });
    // Five buyers race for three jackets.
    const { build } = await import('../../../src/data/factories');
    const { ShopApi } = await import('../../../src/api/shop-api');
    const buyers = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const u = build.user();
        await api.createUser(u);
        const client = await ShopApi.create(profile.apiUrl);
        await client.login(u);
        await client.addToCart(jacket.id);
        return client;
      }),
    );
    const results = await Promise.all(buyers.map((b) => b.post('/orders', { body: build.checkout(), expectStatus: 'any' })));
    await Promise.all(buyers.map((b) => b.dispose()));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect(await db.stockOf(jacket.sku)).toBe(0);
  });
});
