import type { Locator, Page } from '@playwright/test';
import type { HealTarget, SelfHealer } from '../src/healing/self-healing';

export abstract class BasePage {
  constructor(
    protected readonly page: Page,
    protected readonly healer?: SelfHealer,
  ) {}

  /** Resolve an element through the self-healer when one is available. */
  protected async el(target: HealTarget): Promise<Locator> {
    if (this.healer) return this.healer.resolve(target);
    return typeof target.selector === 'string' ? this.page.locator(target.selector) : target.selector(this.page);
  }
}
