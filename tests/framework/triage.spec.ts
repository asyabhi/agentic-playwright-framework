import { test, expect } from '@playwright/test';
import { renderTriageMarkdown, triageHeuristically, triageWithLlm, type FailureRecord } from '../../src/agents/triage-agent';
import { ScriptedLlm, mock } from '../../src/llm';

const base: Omit<FailureRecord, 'id' | 'error' | 'outcome'> = {
  title: 't',
  file: 'tests/x.spec.ts',
  line: 1,
  project: 'e2e',
  status: 'failed',
  retries: 0,
  durationMs: 10,
  steps: [],
  annotations: [],
};
const failures: FailureRecord[] = [
  { ...base, id: 'a', outcome: 'unexpected', error: 'page.goto: net::ERR_NAME_NOT_RESOLVED at https://x' },
  {
    ...base,
    id: 'b',
    outcome: 'unexpected',
    error: "Error: locator.click: Timeout 5000ms exceeded.\n  - waiting for locator('#buy')",
  },
  { ...base, id: 'c', outcome: 'flaky', error: 'whatever' },
  {
    ...base,
    id: 'd',
    outcome: 'unexpected',
    error: 'expect(locator).toHaveText(expected) failed\nExpected: "$29.99"\nReceived: "$31.99"',
  },
  { ...base, id: 'e', outcome: 'unexpected', error: 'Error: Epic sadface: Sorry, this user has been locked out.' },
];

test('heuristic triage classifies common failure shapes', () => {
  const r = triageHeuristically(failures);
  expect(Object.fromEntries(r.items.map((i) => [i.id, i.category]))).toEqual({
    a: 'ENVIRONMENT',
    b: 'LOCATOR_DRIFT',
    c: 'FLAKY',
    d: 'PRODUCT_BUG',
    e: 'TEST_DATA',
  });
});

test('LLM triage uses forced structured output and backfills skipped items', async () => {
  const llm = new ScriptedLlm(() =>
    mock.tool('submit_triage', {
      summary: '- Price mismatch looks like a real bug',
      items: [
        {
          id: 'd',
          category: 'PRODUCT_BUG',
          confidence: 0.9,
          rootCause: 'Price changed to $31.99',
          suggestedFix: 'Raise a defect',
        },
      ],
    }),
  );
  const r = await triageWithLlm(llm, failures);
  expect(llm.requests[0].forceTool).toBe('submit_triage');
  expect(r.engine).toBe('llm');
  expect(r.items).toHaveLength(failures.length);
  expect(r.items[0]).toMatchObject({ id: 'd', confidence: 0.9 });

  const md = renderTriageMarkdown(r, failures);
  expect(md).toContain('| t | `PRODUCT_BUG` | 90% | Price changed to $31.99 |');
});
