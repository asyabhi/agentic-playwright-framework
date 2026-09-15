import path from 'node:path';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { env } from '../config/env';
import { writeFileEnsured } from '../utils/fs';
import { estimateUsd, formatUsage, type Usage } from '../llm/usage';

/** Sums LLM token usage across the run and writes agent-artifacts/usage/summary.json. */
export default class UsageReporter implements Reporter {
  private readonly perTest: Array<{ title: string } & Usage> = [];

  printsToStdio() {
    return false;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    for (const a of [...test.annotations, ...(result.annotations ?? [])]) {
      if (a.type !== 'llm-usage' || !a.description) continue;
      this.perTest.push({
        title: test.titlePath().filter(Boolean).slice(2).join(' > '),
        ...(JSON.parse(a.description) as Usage),
      });
    }
  }

  onEnd() {
    if (!this.perTest.length) return;
    const total = this.perTest.reduce<Usage>(
      (t, u) => ({
        calls: t.calls + u.calls,
        inputTokens: t.inputTokens + u.inputTokens,
        outputTokens: t.outputTokens + u.outputTokens,
      }),
      { calls: 0, inputTokens: 0, outputTokens: 0 },
    );
    const top = [...this.perTest].sort((a, b) => estimateUsd(b) - estimateUsd(a)).slice(0, 10);
    writeFileEnsured(
      path.join(env.artifactsDir, 'usage', 'summary.json'),
      JSON.stringify({ total: { ...total, estimatedUsd: estimateUsd(total) }, top }, null, 2),
    );
    console.log(`[llm-usage] ${formatUsage(total)}`);
  }
}
