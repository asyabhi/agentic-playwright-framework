import type { Locator, Page, TestInfo } from '@playwright/test';
import { env, type HealingMode } from '../config/env';
import type { LlmClient } from '../llm/types';
import { toolUsesOf } from '../llm/types';
import { truncate } from '../utils/fs';
import { createLogger } from '../utils/logger';
import { HealingStore } from './healing-store';
import { buildLocator, describeSpec, type LocatorSpec } from './locator-spec';

const log = createLogger('healing');

export interface HealTarget {
  /** Stable id, e.g. "LoginPage.submit". Used as the cache key. */
  key: string;
  /** What the element is, in plain words. This is what the LLM heals against. */
  description: string;
  /** Primary selector (string for page.locator) or a factory. */
  selector: string | ((page: Page) => Locator);
}

const PROPOSE_TOOL = 'propose_locators';
const SYSTEM = `You repair broken Playwright locators.
Given an element description, the selector that no longer matches, and the page's ARIA snapshot plus
a list of elements with useful attributes, propose up to 3 replacement locators, best first.
Preference order: role+name, label, placeholder, testid, text, css. A locator must match exactly one element.
If the element truly is not on the page, return an empty list and say why.`;

const proposeSchema = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      maxItems: 3,
      items: {
        type: 'object',
        properties: {
          strategy: { type: 'string', enum: ['role', 'text', 'label', 'placeholder', 'testid', 'css'] },
          role: { type: 'string', description: 'ARIA role, for strategy=role' },
          name: { type: 'string', description: 'Accessible name, for strategy=role' },
          value: { type: 'string', description: 'Text/label/placeholder/testid/css value' },
          exact: { type: 'boolean' },
        },
        required: ['strategy'],
      },
    },
    reason: { type: 'string' },
  },
  required: ['candidates', 'reason'],
};

/**
 * Wraps locator resolution: try the primary selector, then a previously healed one,
 * then ask the LLM. Every heal is annotated on the test so it cannot pass silently.
 */
export interface SelfHealerOptions {
  /** Returns the LLM to use, or undefined when none is configured. */
  llm: () => LlmClient | undefined;
  testInfo?: TestInfo;
  store?: HealingStore;
  mode?: HealingMode;
  /** How long the primary selector gets before healing kicks in. */
  probeTimeoutMs?: number;
}

export class SelfHealer {
  private readonly store: HealingStore;
  private readonly mode: HealingMode;
  private readonly probeTimeout: number;
  private readonly testInfo?: TestInfo;

  constructor(
    private readonly page: Page,
    private readonly opts: SelfHealerOptions,
  ) {
    this.store = opts.store ?? new HealingStore();
    this.mode = opts.mode ?? env.healingMode;
    this.probeTimeout = opts.probeTimeoutMs ?? env.healingProbeTimeoutMs;
    this.testInfo = opts.testInfo;
  }

  async resolve(target: HealTarget): Promise<Locator> {
    const primary = typeof target.selector === 'string' ? this.page.locator(target.selector) : target.selector(this.page);
    if (this.mode === 'off' || (await this.isUnique(primary, this.probeTimeout))) return primary;

    const original = typeof target.selector === 'string' ? target.selector : primary.toString();
    log.warn(`"${target.key}" did not resolve: ${original}`);

    const cached = this.store.get(target.key);
    if (cached) {
      const loc = buildLocator(this.page, cached.healed);
      if (await this.isUnique(loc, 1000)) {
        this.record(target, original, cached.healed, `reused cached heal: ${cached.reason}`);
        return loc;
      }
    }

    const llm = this.mode === 'heal' ? this.opts.llm() : undefined;
    if (!llm) {
      this.annotate(
        'self-healing',
        `${target.key}: selector broken (${original}); healing ${this.mode === 'report' ? 'in report-only mode' : 'unavailable: no LLM configured'}`,
      );
      return primary; // let the test fail normally, with the annotation for triage
    }

    const { candidates, reason } = await this.propose(llm, target, original);
    for (const spec of candidates) {
      const loc = buildLocator(this.page, spec);
      if (await this.isUnique(loc, 500)) {
        this.record(target, original, spec, reason);
        return loc;
      }
      log.debug(`candidate rejected: ${describeSpec(spec)}`);
    }
    this.annotate('self-healing', `${target.key}: could not heal (${original}). ${reason}`);
    return primary;
  }

  private async isUnique(loc: Locator, timeout: number): Promise<boolean> {
    try {
      await loc.first().waitFor({ state: 'attached', timeout });
      return (await loc.count()) === 1;
    } catch {
      return false;
    }
  }

  private async propose(
    llm: LlmClient,
    target: HealTarget,
    original: string,
  ): Promise<{ candidates: LocatorSpec[]; reason: string }> {
    const aria = await this.page
      .locator('body')
      .ariaSnapshot({ timeout: 5000 })
      .catch(() => '(unavailable)');
    const attrs = await this.page
      .evaluate(() =>
        Array.from(document.querySelectorAll('[id],[name],[data-test],[data-testid],[aria-label],[placeholder]'))
          .slice(0, 300)
          .map((el) => {
            const a = (n: string) => el.getAttribute(n);
            const parts = [el.tagName.toLowerCase()];
            for (const n of ['id', 'name', 'data-test', 'data-testid', 'aria-label', 'placeholder', 'type', 'role'])
              if (a(n)) parts.push(`${n}="${a(n)}"`);
            const text = (el.textContent ?? '').trim().slice(0, 40);
            return `<${parts.join(' ')}>${text}`;
          })
          .join('\n'),
      )
      .catch(() => '');

    const res = await llm.complete({
      system: SYSTEM,
      forceTool: PROPOSE_TOOL,
      tools: [{ name: PROPOSE_TOOL, description: 'Return replacement locator candidates.', inputSchema: proposeSchema }],
      maxTokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            `Element: ${target.description}`,
            `Broken selector: ${original}`,
            `URL: ${this.page.url()}`,
            `\nARIA snapshot:\n${truncate(aria, 15_000)}`,
            `\nElements with attributes:\n${truncate(attrs, 8_000)}`,
          ].join('\n'),
        },
      ],
    });
    const input = toolUsesOf(res)[0]?.input as { candidates?: LocatorSpec[]; reason?: string } | undefined;
    return { candidates: input?.candidates ?? [], reason: input?.reason ?? 'no reason given' };
  }

  private record(target: HealTarget, original: string, spec: LocatorSpec, reason: string) {
    const expr = describeSpec(spec);
    this.store.upsert({
      key: target.key,
      description: target.description,
      original,
      healed: spec,
      healedExpression: expr,
      url: this.page.url(),
      reason,
      test: this.testInfo?.titlePath.join(' › '),
    });
    log.warn(`healed "${target.key}" → ${expr}`);
    this.annotate('self-healed', `${target.key}: ${original} → ${expr} (${reason})`);
  }

  private annotate(type: string, description: string) {
    this.testInfo?.annotations.push({ type, description });
  }
}
