import fs from 'node:fs';
import path from 'node:path';
import type { FullResult, Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter';
import { env, llmAvailable } from '../config/env';
import { createLlm } from '../llm';
import { writeFileEnsured } from '../utils/fs';
import { renderTriageMarkdown, triageHeuristically, triageWithLlm, type FailureRecord } from '../agents/triage-agent';

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const stripAnsi = (s: string) => s.replace(ANSI, '');

function flattenSteps(steps: TestStep[], out: string[] = [], depth = 0): string[] {
  for (const s of steps) {
    if (s.category === 'test.step' || s.category === 'expect' || s.category === 'pw:api') {
      out.push(`${'  '.repeat(depth)}${s.error ? 'FAIL' : 'ok'} ${s.title}`);
    }
    flattenSteps(s.steps, out, depth + 1);
  }
  return out;
}

/** Turns collected results into failure records (exported for the CLI and tests). */
export function collectFailures(results: Map<TestCase, TestResult>): FailureRecord[] {
  const failures: FailureRecord[] = [];
  for (const [test, last] of results) {
    const outcome = test.outcome();
    if (outcome !== 'unexpected' && outcome !== 'flaky') continue;
    const failed = outcome === 'flaky' ? (test.results.find((r) => r.status !== 'passed') ?? last) : last;
    const ctx = failed.attachments.find((a) => a.name === 'error-context' && a.path);
    failures.push({
      id: test.id,
      title: test.titlePath().filter(Boolean).slice(2).join(' > '),
      file: path.relative(process.cwd(), test.location.file),
      line: test.location.line,
      project: test.parent.project()?.name ?? '',
      status: failed.status,
      outcome,
      retries: test.results.length - 1,
      durationMs: failed.duration,
      error: stripAnsi(failed.errors.map((e) => e.stack ?? e.message ?? '').join('\n---\n')),
      steps: flattenSteps(failed.steps),
      annotations: [...test.annotations, ...(failed.annotations ?? [])],
      pageSnapshot: ctx?.path && fs.existsSync(ctx.path) ? fs.readFileSync(ctx.path, 'utf8') : undefined,
    });
  }
  return failures;
}

/**
 * Collects failures during the run and, at the end, asks the triage agent to
 * classify them. Writes <artifacts>/triage/{failures,triage-report}.json and triage-report.md.
 */
export default class TriageReporter implements Reporter {
  private readonly results = new Map<TestCase, TestResult>();
  private readonly outDir: string;

  constructor(options: { outputDir?: string } = {}) {
    this.outDir = options.outputDir ?? path.join(env.artifactsDir, 'triage');
  }

  printsToStdio() {
    return false;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    this.results.set(test, result);
  }

  async onEnd(_result: FullResult) {
    const failures = collectFailures(this.results);
    fs.rmSync(this.outDir, { recursive: true, force: true });
    if (!failures.length) return;

    writeFileEnsured(path.join(this.outDir, 'failures.json'), JSON.stringify(failures, null, 2));
    const report = await triage(failures);
    writeFileEnsured(path.join(this.outDir, 'triage-report.json'), JSON.stringify(report, null, 2));
    const md = writeFileEnsured(path.join(this.outDir, 'triage-report.md'), renderTriageMarkdown(report, failures));
    console.log(`\n[triage] ${failures.length} failure(s) triaged by ${report.engine} -> ${md}`);
  }
}

export async function triage(failures: FailureRecord[]) {
  if (env.triageEnabled && llmAvailable()) {
    try {
      return await triageWithLlm(createLlm(), failures);
    } catch (err) {
      console.error(`[triage] LLM triage failed, using heuristics: ${(err as Error).message}`);
    }
  }
  return triageHeuristically(failures);
}
