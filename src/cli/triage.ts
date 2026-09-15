#!/usr/bin/env node
import path from 'node:path';
import { env } from '../config/env';
import { readJson, writeFileEnsured } from '../utils/fs';
import { renderTriageMarkdown, type FailureRecord } from '../agents/triage-agent';
import { triage } from '../reporters/triage-reporter';

/** Re-run triage on the failures captured by the last test run (e.g. after adding an API key). */
const dir = process.argv[2] ?? path.join(env.artifactsDir, 'triage');
const failures = readJson<FailureRecord[]>(path.join(dir, 'failures.json'), []);
if (!failures.length) {
  console.log(`No failures found in ${dir}/failures.json`);
  process.exit(0);
}
const report = await triage(failures);
writeFileEnsured(path.join(dir, 'triage-report.json'), JSON.stringify(report, null, 2));
const md = renderTriageMarkdown(report, failures);
writeFileEnsured(path.join(dir, 'triage-report.md'), md);
console.log(md);
