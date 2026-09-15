import { test as base, expect } from '@playwright/test';
import { env, llmAvailable } from '../config/env';
import { createLlm, type LlmClient } from '../llm';
import { trackUsage } from '../llm/usage';
import { PlaywrightMcp } from '../mcp/playwright-mcp';
import { launchCdpBrowser, type CdpBrowser } from '../mcp/cdp-browser';
import { SelfHealer } from '../healing/self-healing';
import { runAssertion, runQuery, runStep } from '../agents/step-agent';
import { formatTrace, type AgentResult } from '../agent/agent-loop';

export interface AiDriver {
  /** Perform a natural-language action on the current page. */
  step(instruction: string): Promise<AgentResult>;
  /** Assert a natural-language expectation; fails the test if it does not hold. */
  expect(expectation: string): Promise<AgentResult>;
  /** Read a value from the page. */
  query(question: string): Promise<string>;
  /** Background the agent should know for every step (test data, persona). */
  setContext(context: string): void;
}

type Fixtures = {
  llm: LlmClient;
  healer: SelfHealer;
};

type AgenticFixtures = {
  ai: AiDriver;
  cdpBrowser: CdpBrowser;
};

/**
 * Base test: standard Playwright plus a self-healing locator helper.
 * Works with every browser project.
 */
export const test = base.extend<Fixtures>({
  llm: async ({}, use, testInfo) => {
    // Lazy: only construct a client when something actually calls the LLM.
    let client: LlmClient | undefined;
    const tracked = trackUsage({ name: 'lazy', complete: (req) => (client ??= createLlm()).complete(req) });
    await use(tracked.client);
    if (tracked.usage.calls > 0) {
      // Read by the usage reporter; also visible in the HTML report.
      testInfo.annotations.push({ type: 'llm-usage', description: JSON.stringify(tracked.usage) });
    }
  },
  healer: async ({ page, llm }, use, testInfo) => {
    await use(new SelfHealer(page, { llm: () => (llm.name !== 'lazy' || llmAvailable() ? llm : undefined), testInfo }));
  },
});

/**
 * Agentic test: the test's page lives in a Chromium that also exposes CDP, and
 * Playwright MCP attaches to that same browser. The agent and your own
 * `expect(page)` assertions act on the very same tab. Chromium only.
 */
export const agenticTest = test.extend<AgenticFixtures>({
  // One persistent Chromium per test, exposing CDP so MCP can drive this exact tab.
  cdpBrowser: async ({ playwright, contextOptions, headless }, use, testInfo) => {
    const browser = await launchCdpBrowser({
      browserType: playwright.chromium,
      headless,
      executablePath: env.browserExecutablePath,
      profileDir: testInfo.outputPath('agent-profile'),
      contextOptions,
    });
    await use(browser);
    await browser.close();
  },
  context: async ({ cdpBrowser }, use) => {
    await use(cdpBrowser.context);
  },
  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? (await context.newPage()));
  },
  ai: async ({ cdpBrowser, llm }, use, testInfo) => {
    testInfo.skip(llm.name === 'lazy' && !llmAvailable(), 'Agentic tests need ANTHROPIC_API_KEY (or LLM_PROVIDER=mock).');
    let mcp: PlaywrightMcp | undefined;
    let background = '';
    const deps = async () => ({
      llm,
      mcp: (mcp ??= await PlaywrightMcp.connect({ cdpEndpoint: cdpBrowser.endpoint, outputDir: testInfo.outputPath('mcp') })),
      maxSteps: env.maxSteps,
    });
    const attach = (name: string, r: AgentResult) => testInfo.attach(name, { body: formatTrace(r), contentType: 'text/plain' });

    const driver: AiDriver = {
      setContext: (c) => void (background = c),
      step: (instruction) =>
        base.step(
          `AI step: ${instruction}`,
          async () => {
            const r = await runStep(await deps(), instruction, background);
            await attach(`agent step - ${instruction}`, r);
            if (r.status !== 'passed') throw new Error(`AI step failed (${r.status}): ${r.summary}`);
            return r;
          },
          { box: true },
        ),
      expect: (expectation) =>
        base.step(
          `AI expect: ${expectation}`,
          async () => {
            const r = await runAssertion(await deps(), expectation);
            await attach(`agent assertion - ${expectation}`, r);
            expect(r.status, `AI assertion "${expectation}": ${r.summary}`).toBe('passed');
            return r;
          },
          { box: true },
        ),
      query: (question) => base.step(`AI query: ${question}`, async () => runQuery(await deps(), question), { box: true }),
    };

    await use(driver);
    await mcp?.close();
  },
});

export { expect };
