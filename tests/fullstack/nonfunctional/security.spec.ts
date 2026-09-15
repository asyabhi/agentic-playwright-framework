import { test, expect } from '../../../src/fixtures/fullstack';
import { INJECTION_PAYLOADS, missingSecurityHeaders } from '../../../src/checks/security';

/** Baseline security checks. Not a replacement for a proper DAST scan (e.g. OWASP ZAP). */
test.describe('Security baseline', { tag: '@security' }, () => {
  test('HTML and API responses carry security headers', async ({ api, request, profile }) => {
    const html = await request.get(profile.appUrl);
    expect(missingSecurityHeaders(html.headers()), 'HTML').toEqual([]);
    const json = await api.get('/products');
    expect(missingSecurityHeaders(json.responseHeaders), 'API').toEqual([]);
  });

  test('session cookie is HttpOnly and SameSite', async ({ page, user, profile }) => {
    await page.request.post(`${profile.apiUrl}/auth/login`, { data: { username: user.username, password: user.password } });
    const cookie = (await page.context().cookies()).find((c) => c.name === 'session');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  });

  for (const payload of INJECTION_PAYLOADS) {
    test(`login rejects injection payload ${JSON.stringify(payload)}`, async ({ api }) => {
      const res = await api.post('/auth/login', { body: { username: payload, password: payload }, expectStatus: 'any' });
      expect(res.status, JSON.stringify(res.responseBody)).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    });
  }

  test('malformed and oversized bodies are rejected cleanly', async ({ userApi }) => {
    const bad = await userApi.post('/cart/items', {
      body: '{not json',
      headers: { 'content-type': 'application/json' },
      expectStatus: 'any',
    });
    expect(bad.status).toBe(400);
    const huge = await userApi.post('/cart/items', { body: { productId: 1, pad: 'x'.repeat(200_000) }, expectStatus: 'any' });
    expect(huge.status).toBe(413);
  });

  test('forged and expired tokens are refused', async ({ api, userApi }) => {
    api.setToken('f'.repeat(48));
    await api.get('/cart', { expectStatus: 401 });
    await userApi.post('/auth/logout', { expectStatus: 204 });
    await userApi.get('/cart', { expectStatus: 401 });
  });

  test('errors do not leak internals', async ({ api }) => {
    const res = await api.get('/products/abc', { expectStatus: 'any' });
    expect(JSON.stringify(res.responseBody)).not.toMatch(/sqlite|stack|at \w+ \(|node_modules/i);
  });
});
