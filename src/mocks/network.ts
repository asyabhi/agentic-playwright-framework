import type { BrowserContext, Page, Route } from '@playwright/test';

type Target = Page | BrowserContext;

export interface MockOptions {
  status?: number;
  json?: unknown;
  body?: string;
  headers?: Record<string, string>;
  delayMs?: number;
  /** Only mock this HTTP method. */
  method?: string;
  /** Only mock the first N matching calls. */
  times?: number;
}

/** Stub an API route: `await mockApi(page, '**\/api/products*', { status: 500, json: { error: 'boom' } })`. */
export async function mockApi(target: Target, url: string | RegExp, opts: MockOptions) {
  const handler = async (route: Route) => {
    if (opts.method && route.request().method() !== opts.method.toUpperCase()) return route.fallback();
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    await route.fulfill({
      status: opts.status ?? 200,
      headers: opts.headers,
      ...(opts.json !== undefined ? { json: opts.json } : { body: opts.body ?? '' }),
    });
  };
  await target.route(url, handler, opts.times ? { times: opts.times } : undefined);
}

/** Change a real response on the way through (keeps the rest of the payload real). */
export async function patchJson<T>(target: Target, url: string | RegExp, patch: (body: T) => T) {
  await target.route(url, async (route) => {
    const response = await route.fetch();
    const body = patch((await response.json()) as T);
    await route.fulfill({ response, json: body });
  });
}

/** Simulate the backend being down. */
export async function failNetwork(
  target: Target,
  url: string | RegExp,
  errorCode: 'failed' | 'timedout' | 'connectionrefused' = 'failed',
) {
  await target.route(url, (route) => route.abort(errorCode));
}

/**
 * Record or replay traffic from a HAR file. Set HAR_MODE=record to refresh recordings.
 */
export async function useHar(target: Target, file: string, url: string | RegExp) {
  const update = process.env.HAR_MODE === 'record';
  await target.routeFromHAR(file, { url, update, notFound: 'fallback' });
}
