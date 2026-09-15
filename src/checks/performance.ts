import type { Page } from '@playwright/test';

export interface PageTimings {
  ttfbMs: number;
  domContentLoadedMs: number;
  loadMs: number;
  lcpMs: number | null;
  transferKb: number;
  requests: number;
}

/** Navigation Timing + LCP from the browser (Chromium reports LCP; others return null). */
export async function measurePage(page: Page): Promise<PageTimings> {
  await page.waitForLoadState('load');
  return page.evaluate(async () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const lcp = await new Promise<number | null>((resolve) => {
      if (!PerformanceObserver.supportedEntryTypes?.includes('largest-contentful-paint')) return resolve(null);
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        resolve(entries.length ? entries[entries.length - 1].startTime : null);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      setTimeout(() => resolve(null), 1000);
    });
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    return {
      ttfbMs: Math.round(nav.responseStart - nav.startTime),
      domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd - nav.startTime),
      loadMs: Math.round(nav.loadEventEnd - nav.startTime),
      lcpMs: lcp === null ? null : Math.round(lcp),
      transferKb: Math.round((nav.transferSize + resources.reduce((s, r) => s + (r.transferSize || 0), 0)) / 1024),
      requests: resources.length + 1,
    };
  });
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** Fire `fn` `iterations` times with `concurrency` in flight; returns latency samples. */
export async function sampleLatency(fn: () => Promise<unknown>, iterations = 30, concurrency = 5): Promise<number[]> {
  const samples: number[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < iterations) {
        next++;
        const t = performance.now();
        await fn();
        samples.push(performance.now() - t);
      }
    }),
  );
  return samples;
}
