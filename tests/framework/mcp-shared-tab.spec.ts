import { agenticTest, expect } from '../../src/fixtures';
import { ScriptedLlm, mock } from '../../src/llm';
import { lastToolOutput, refFor } from './helpers';

/**
 * Proves the key integration: Playwright MCP attaches to the test's own browser,
 * so AI steps and ordinary Playwright assertions see the same tab.
 * A scripted LLM plays the model; the MCP server and browser are real.
 */
const loginScript = new ScriptedLlm((req, turn) => {
  const out = lastToolOutput(req);
  switch (turn) {
    case 0:
      return mock.tool('browser_snapshot', {});
    case 1:
      return mock.tool('browser_type', { element: 'Username', target: refFor(out, 'textbox "Username"'), text: 'demo' });
    case 2:
      return mock.tool('browser_snapshot', {});
    case 3:
      return mock.tool('browser_type', { element: 'Password', target: refFor(out, 'textbox "Password"'), text: 'secret' });
    case 4:
      return mock.tool('browser_snapshot', {});
    case 5:
      return mock.tool('browser_click', { element: 'Log in', target: refFor(out, 'button "Log in"') });
    default:
      return mock.tool('finish', { status: 'passed', summary: 'Logged in' });
  }
});

const test = agenticTest.extend({
  llm: async ({}, use) => use(loginScript),
});

test('AI step and Playwright assertions share the same page', async ({ page, ai }, testInfo) => {
  await page.goto('/');
  const result = await ai.step('Log in as demo/secret');

  // Ordinary Playwright sees what the agent did.
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible();

  // MCP reported the Playwright code it ran; this is what the generator records.
  expect(result.code.join('\n')).toContain(`getByRole('button', { name: 'Log in' })`);
  expect(testInfo.attachments.some((a) => a.name.startsWith('agent step'))).toBe(true);
});

const assertScript = (verdict: 'passed' | 'failed') =>
  new ScriptedLlm((req, turn) => {
    if (turn === 0) return mock.tool('browser_snapshot', {});
    // A read-only oracle must not be offered interaction tools.
    const names = req.tools?.map((t) => t.name) ?? [];
    if (names.includes('browser_click')) throw new Error('assert agent was given browser_click');
    return mock.tool('finish', {
      status: verdict,
      summary: lastToolOutput(req).includes('Demo Store') ? 'title seen' : 'no title',
    });
  });

test.describe('ai.expect', () => {
  const passing = agenticTest.extend({ llm: async ({}, use) => use(assertScript('passed')) });
  const failing = agenticTest.extend({ llm: async ({}, use) => use(assertScript('failed')) });

  passing('passes when the oracle agrees', async ({ page, ai }) => {
    await page.goto('/');
    const r = await ai.expect('The Demo Store heading is visible');
    expect(r.summary).toBe('title seen');
  });

  failing('fails the test when the oracle disagrees', async ({ page, ai }) => {
    failing.fail(); // expected failure: this is the behaviour under test
    await page.goto('/');
    await ai.expect('A checkout button is visible');
  });
});
