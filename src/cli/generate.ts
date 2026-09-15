#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { env } from '../config/env';
import { createLlm } from '../llm';
import { generateTest } from '../agents/test-generator';
import { formatTrace } from '../agent/agent-loop';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: env.baseUrl },
    goal: { type: 'string' },
    name: { type: 'string' },
    out: { type: 'string', default: 'tests/generated' },
    'max-steps': { type: 'string', default: String(env.maxSteps) },
    'fix-attempts': { type: 'string', default: '2' },
    project: { type: 'string', default: 'generated' },
    headed: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help || !values.goal) {
  console.log(`Usage: npm run agent:generate -- --goal "<what the user does>" [options]

  --url <url>            start page (default BASE_URL: ${env.baseUrl})
  --goal <text>          the journey to automate (required)
  --name <slug>          spec file name (default: derived from goal)
  --out <dir>            output folder (default tests/generated)
  --max-steps <n>        exploration step budget (default ${env.maxSteps})
  --fix-attempts <n>     run-and-repair rounds, 0 to skip running (default 2)
  --project <name>       Playwright project used for validation (default generated)
  --headed               watch the exploring browser`);
  process.exit(values.goal ? 0 : 1);
}

const slug =
  values.name ??
  values.goal
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);

const result = await generateTest({
  llm: createLlm(),
  url: values.url!,
  goal: values.goal,
  name: slug,
  outDir: values.out!,
  maxSteps: Number(values['max-steps']),
  maxFixAttempts: Number(values['fix-attempts']),
  project: values.project!,
  headless: !values.headed,
});

console.log(`\n${formatTrace(result.exploration)}\n`);
const verdict = result.passed === null ? 'not run' : result.passed ? 'PASSING' : 'FAILING - review needed';
console.log(`Generated ${result.file} (${verdict}, ${result.attempts} run(s))`);
process.exit(result.passed === false ? 2 : 0);
