import type { LlmClient } from '../llm/types';
import { toolUsesOf } from '../llm/types';
import { truncate } from '../utils/fs';

export const CATEGORIES = ['PRODUCT_BUG', 'TEST_BUG', 'LOCATOR_DRIFT', 'FLAKY', 'ENVIRONMENT', 'TEST_DATA', 'UNKNOWN'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface FailureRecord {
  id: string;
  title: string;
  file: string;
  line: number;
  project: string;
  status: string;
  outcome: 'unexpected' | 'flaky';
  retries: number;
  durationMs: number;
  error: string;
  steps: string[];
  annotations: Array<{ type: string; description?: string }>;
  pageSnapshot?: string;
}

export interface TriageItem {
  id: string;
  category: Category;
  confidence: number;
  rootCause: string;
  suggestedFix: string;
}

export interface TriageReport {
  generatedAt: string;
  engine: 'llm' | 'heuristic';
  summary: string;
  items: TriageItem[];
}

const SYSTEM = `You are a senior QA lead triaging Playwright test failures.
Classify each failure into exactly one category:
- PRODUCT_BUG: the application behaves incorrectly (wrong value, missing feature, server error caused by the app).
- TEST_BUG: the test's own logic or expectation is wrong.
- LOCATOR_DRIFT: the UI changed and a selector no longer matches (locator timeouts, strict mode violations, self-healing annotations).
- FLAKY: passed on retry, or timing/race related.
- ENVIRONMENT: network, DNS, browser launch, service down, missing secrets.
- TEST_DATA: missing or stale data, fixtures or accounts.
- UNKNOWN: not enough evidence.
Ground every claim in the error text, steps, annotations or page snapshot. Be concise and actionable.
In the summary, group failures that share a root cause and list those groups first.`;

const schema = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Markdown overview, at most ~8 bullet points.' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          category: { type: 'string', enum: [...CATEGORIES] },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
          rootCause: { type: 'string' },
          suggestedFix: { type: 'string' },
        },
        required: ['id', 'category', 'confidence', 'rootCause', 'suggestedFix'],
      },
    },
  },
  required: ['summary', 'items'],
};

export async function triageWithLlm(llm: LlmClient, failures: FailureRecord[]): Promise<TriageReport> {
  const payload = failures.map((f) => ({
    ...f,
    error: truncate(f.error, 3000),
    steps: f.steps.slice(-15),
    pageSnapshot: f.pageSnapshot ? truncate(f.pageSnapshot, 4000) : undefined,
  }));
  const res = await llm.complete({
    system: SYSTEM,
    forceTool: 'submit_triage',
    maxTokens: 8000,
    tools: [{ name: 'submit_triage', description: 'Submit the triage result.', inputSchema: schema }],
    messages: [{ role: 'user', content: `Failures (JSON):\n${JSON.stringify(payload, null, 2)}` }],
  });
  const out = toolUsesOf(res)[0]?.input as Pick<TriageReport, 'summary' | 'items'> | undefined;
  if (!out?.items) throw new Error('Triage model returned no result');
  // Anything the model skipped still gets a row, from the heuristics.
  const fallback = triageHeuristically(failures).items;
  const seen = new Set(out.items.map((i) => i.id));
  const items = [...out.items, ...fallback.filter((i) => !seen.has(i.id))];
  return { generatedAt: new Date().toISOString(), engine: 'llm', summary: out.summary, items };
}

/** Rule-based fallback so the report is still useful without an API key. */
export function triageHeuristically(failures: FailureRecord[]): TriageReport {
  const items = failures.map<TriageItem>((f) => {
    const e = f.error;
    const rule = (category: Category, confidence: number, rootCause: string, suggestedFix: string): TriageItem => ({
      id: f.id,
      category,
      confidence,
      rootCause,
      suggestedFix,
    });
    const selfHealingNote = f.annotations.some((a) => a.type.startsWith('self-heal'));
    if (f.outcome === 'flaky') return rule('FLAKY', 0.8, 'Passed on retry.', 'Look for missing web-first waits or shared state.');
    if (/net::ERR_|ECONNREFUSED|ENOTFOUND|getaddrinfo|Executable doesn't exist|browserType\.launch|ANTHROPIC_API_KEY/i.test(e))
      return rule(
        'ENVIRONMENT',
        0.8,
        'Network, browser or configuration problem.',
        'Check the target URL, proxy, browser install and secrets.',
      );
    if (selfHealingNote || /strict mode violation|resolved to 0 elements|waiting for (locator|getBy)/i.test(e))
      return rule(
        'LOCATOR_DRIFT',
        0.6,
        'A locator no longer matches the page.',
        'Update the page object; see the healing report for a suggestion.',
      );
    if (/locked out|invalid credentials|username and password do not match/i.test(e))
      return rule('TEST_DATA', 0.6, 'Credentials or account state look wrong.', 'Verify test accounts and secrets.');
    if (/expect\(.*\)\.(toHave|toBe|toEqual|toContain)|AI assertion/i.test(e))
      return rule(
        'PRODUCT_BUG',
        0.4,
        'An assertion on application output failed.',
        'Reproduce manually and confirm expected vs actual.',
      );
    if (/Timeout \d+ms exceeded/i.test(e)) return rule('FLAKY', 0.4, 'Timed out.', 'Check page performance and waits.');
    return rule('UNKNOWN', 0.2, 'No rule matched.', 'Inspect the trace.');
  });
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
  const summary = [...counts].map(([c, n]) => `- **${c}**: ${n}`).join('\n');
  return { generatedAt: new Date().toISOString(), engine: 'heuristic', summary, items };
}

export function renderTriageMarkdown(report: TriageReport, failures: FailureRecord[]): string {
  const byId = new Map(failures.map((f) => [f.id, f]));
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const rows = report.items.map((i) => {
    const f = byId.get(i.id);
    const where = f ? `\`${f.file}:${f.line}\`` : '';
    return `| ${cell(f?.title ?? i.id)} | \`${i.category}\` | ${Math.round(i.confidence * 100)}% | ${cell(i.rootCause)} | ${cell(i.suggestedFix)} | ${where} |`;
  });
  const engine = report.engine === 'llm' ? 'triage agent' : 'heuristic fallback (no LLM configured)';
  return [
    '# Failure triage',
    '',
    `Generated ${report.generatedAt} by the ${engine}. ${failures.length} failure(s).`,
    '',
    '## Summary',
    '',
    report.summary,
    '',
    '## Details',
    '',
    '| Test | Category | Confidence | Root cause | Suggested fix | Location |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}
