import type { Locator, Page } from '@playwright/test';

type AriaRole = Parameters<Page['getByRole']>[0];

/** A locator the LLM may propose. It is data, never evaluated code. */
export type LocatorSpec =
  | { strategy: 'role'; role: string; name?: string; exact?: boolean }
  | { strategy: 'text'; value: string; exact?: boolean }
  | { strategy: 'label'; value: string; exact?: boolean }
  | { strategy: 'placeholder'; value: string; exact?: boolean }
  | { strategy: 'testid'; value: string }
  | { strategy: 'css'; value: string };

export function buildLocator(page: Page, spec: LocatorSpec): Locator {
  switch (spec.strategy) {
    case 'role':
      return page.getByRole(spec.role as AriaRole, spec.name !== undefined ? { name: spec.name, exact: spec.exact } : {});
    case 'text':
      return page.getByText(spec.value, { exact: spec.exact });
    case 'label':
      return page.getByLabel(spec.value, { exact: spec.exact });
    case 'placeholder':
      return page.getByPlaceholder(spec.value, { exact: spec.exact });
    case 'testid':
      return page.getByTestId(spec.value);
    case 'css':
      return page.locator(spec.value);
    default:
      throw new Error(`Unsupported locator strategy: ${JSON.stringify(spec)}`);
  }
}

export function describeSpec(spec: LocatorSpec): string {
  const opt = (o: Record<string, unknown>) => {
    const entries = Object.entries(o).filter(([, v]) => v !== undefined);
    return entries.length ? `, { ${entries.map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ')} }` : '';
  };
  switch (spec.strategy) {
    case 'role':
      return `page.getByRole(${JSON.stringify(spec.role)}${opt({ name: spec.name, exact: spec.exact })})`;
    case 'text':
      return `page.getByText(${JSON.stringify(spec.value)}${opt({ exact: spec.exact })})`;
    case 'label':
      return `page.getByLabel(${JSON.stringify(spec.value)}${opt({ exact: spec.exact })})`;
    case 'placeholder':
      return `page.getByPlaceholder(${JSON.stringify(spec.value)}${opt({ exact: spec.exact })})`;
    case 'testid':
      return `page.getByTestId(${JSON.stringify(spec.value)})`;
    case 'css':
      return `page.locator(${JSON.stringify(spec.value)})`;
  }
}
