import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { SelfHealer } from '../../src/healing/self-healing';
import { HealingStore } from '../../src/healing/healing-store';
import { ScriptedLlm, mock } from '../../src/llm';

const target = { key: 'Login.submit', description: 'Login submit button', selector: '#login-btn' };

test.describe('self-healing locator', () => {
  test.use({ testIdAttribute: 'data-testid' });

  test('uses the primary selector when it still works (no LLM call)', async ({ page }, testInfo) => {
    const llm = new ScriptedLlm(() => {
      throw new Error('should not be called');
    });
    const healer = new SelfHealer(page, {
      llm: () => llm,
      testInfo,
      store: new HealingStore(testInfo.outputPath('h.json')),
      mode: 'heal',
      probeTimeoutMs: 500,
    });
    await page.goto('/');
    await expect(await healer.resolve(target)).toHaveText('Log in');
    expect(llm.requests).toHaveLength(0);
  });

  test('heals a renamed button, validates candidates, and caches the fix', async ({ page }, testInfo) => {
    const storeFile = testInfo.outputPath('h.json');
    const llm = new ScriptedLlm(() =>
      mock.tool('propose_locators', {
        candidates: [
          { strategy: 'css', value: '#does-not-exist' }, // invalid: must be rejected
          { strategy: 'text', value: 'Add' }, // ambiguous: matches two elements, must be rejected
          { strategy: 'role', role: 'button', name: 'Sign in' },
        ],
        reason: 'Button id and label changed to "Sign in"',
      }),
    );
    const healer = new SelfHealer(page, { llm: () => llm, testInfo, store: new HealingStore(storeFile), probeTimeoutMs: 500 });
    await page.goto('/?v=2');

    const loc = await healer.resolve(target);
    await expect(loc).toHaveText('Sign in');

    // The LLM saw the page, and was forced to answer via the tool.
    expect(llm.requests[0].forceTool).toBe('propose_locators');
    expect(JSON.stringify(llm.requests[0].messages)).toContain('Sign in');

    // The heal is visible on the test and persisted for review.
    const note = testInfo.annotations.find((a) => a.type === 'self-healed');
    expect(note?.description).toContain(`page.getByRole("button", { name: "Sign in" })`);
    const saved = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    expect(saved['Login.submit']).toMatchObject({ original: '#login-btn', hits: 1 });

    // A second resolution reuses the cache without calling the LLM again.
    const again = await new SelfHealer(page, {
      llm: () => llm,
      testInfo,
      store: new HealingStore(storeFile),
      probeTimeoutMs: 300,
    }).resolve(target);
    await expect(again).toHaveText('Sign in');
    expect(llm.requests).toHaveLength(1);
  });

  test('report mode never calls the LLM and flags the broken selector', async ({ page }, testInfo) => {
    const llm = new ScriptedLlm(() => {
      throw new Error('should not be called');
    });
    const healer = new SelfHealer(page, {
      llm: () => llm,
      testInfo,
      store: new HealingStore(testInfo.outputPath('h.json')),
      mode: 'report',
      probeTimeoutMs: 300,
    });
    await page.goto('/?v=2');
    const loc = await healer.resolve(target);
    await expect(loc).toHaveCount(0);
    expect(testInfo.annotations.find((a) => a.type === 'self-healing')?.description).toContain('report-only');
  });
});
