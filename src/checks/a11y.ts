import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

export interface A11yOptions {
  /** CSS selectors to limit the scan to. */
  include?: string[];
  exclude?: string[];
  /** axe rule ids to skip (document why in the test). */
  disableRules?: string[];
  /** Impacts that fail the test. Default: serious and critical. */
  failOn?: Array<'minor' | 'moderate' | 'serious' | 'critical'>;
}

/** WCAG 2.1 AA scan with axe-core. Full results are attached to the report. */
export async function checkA11y(page: Page, testInfo: TestInfo, opts: A11yOptions = {}) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  for (const s of opts.include ?? []) builder = builder.include(s);
  for (const s of opts.exclude ?? []) builder = builder.exclude(s);
  if (opts.disableRules?.length) builder = builder.disableRules(opts.disableRules);
  const results = await builder.analyze();
  await testInfo.attach(`axe-${page.url().split('#')[1] ?? 'page'}`, {
    body: JSON.stringify(results.violations, null, 2),
    contentType: 'application/json',
  });
  const failOn = new Set(opts.failOn ?? ['serious', 'critical']);
  const blocking = results.violations
    .filter((v) => v.impact && failOn.has(v.impact))
    .map(
      (v) =>
        `${v.impact}: ${v.id} - ${v.help} (${v.nodes.length} node(s): ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(', ')})`,
    );
  expect(blocking, `Accessibility violations on ${page.url()}`).toEqual([]);
  return results;
}
