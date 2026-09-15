import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { generateTest } from '../../src/agents/test-generator';
import { ScriptedLlm, mock } from '../../src/llm';
import { lastToolOutput, refFor } from './helpers';

test('explores with real MCP, records code, writes and repairs a spec', async ({ baseURL }, testInfo) => {
  test.setTimeout(90_000);
  let authorTurns = 0;
  const authorPrompts: string[] = [];
  const llm = new ScriptedLlm((req, turn) => {
    if (req.forceTool === 'write_spec') {
      authorTurns++;
      authorPrompts.push(JSON.stringify(req.messages[0].content));
      const body = authorTurns === 1 ? 'expect(1).toBe(2);' : 'expect(1).toBe(1);';
      return mock.tool('write_spec', { code: `import { test, expect } from '@playwright/test';\ntest('x', () => { ${body} });` });
    }
    const out = lastToolOutput(req);
    const steps = [
      () => mock.tool('browser_navigate', { url: `${baseURL}/` }),
      () => mock.tool('browser_snapshot', {}),
      () => mock.tool('browser_type', { target: refFor(out, 'textbox "Username"'), text: 'demo' }),
      () => mock.tool('browser_snapshot', {}),
      () => mock.tool('browser_type', { target: refFor(out, 'textbox "Password"'), text: 'secret', submit: true }),
      () => mock.tool('browser_snapshot', {}),
      () => mock.tool('browser_click', { target: refFor(out, 'button "Add Backpack"') }),
      () => mock.tool('finish', { status: 'passed', summary: 'Checkpoints: cart count shows 1' }),
    ];
    return steps[turn]();
  });

  const runs: string[] = [];
  const result = await generateTest({
    llm,
    url: `${baseURL}/`,
    goal: 'log in and add the backpack',
    name: 'backpack',
    outDir: testInfo.outputPath('generated'),
    maxSteps: 10,
    maxFixAttempts: 2,
    project: 'generated',
    runSpec: (file) => {
      const src = fs.readFileSync(file, 'utf8');
      runs.push(src);
      const passed = src.includes('toBe(1)');
      return { passed, output: passed ? '1 passed' : 'Expected: 2 Received: 1' };
    },
  });

  expect(result.exploration.status).toBe('passed');
  // The author was given the code MCP actually ran.
  expect(authorPrompts[0]).toContain("getByRole('button', { name: 'Add Backpack' })");
  expect(result.exploration.code.length).toBeGreaterThanOrEqual(3);
  expect(result).toMatchObject({ passed: true, attempts: 2 });
  expect(runs).toHaveLength(2);
  const written = fs.readFileSync(result.file, 'utf8');
  expect(written.startsWith('// AI-generated')).toBe(true);
  // The repair prompt contained the failure output.
  const repair = llm.requests.filter((r) => r.forceTool === 'write_spec')[1];
  expect(JSON.stringify(repair.messages)).toContain('Expected: 2 Received: 1');
});
