import type { LlmClient } from '../llm/types';
import type { PlaywrightMcp } from '../mcp/playwright-mcp';
import { runAgent, type AgentResult } from '../agent/agent-loop';
import { mcpTools } from '../agent/mcp-tools';
import { ASSERT_SYSTEM, STEP_SYSTEM } from '../agent/prompts';

const READ_ONLY = new Set(['browser_snapshot', 'browser_wait_for', 'browser_console_messages', 'browser_network_requests']);

export interface StepAgentDeps {
  llm: LlmClient;
  mcp: PlaywrightMcp;
  maxSteps: number;
}

/** Performs a natural-language action (e.g. "add the backpack to the cart"). */
export function runStep(deps: StepAgentDeps, instruction: string, context?: string): Promise<AgentResult> {
  return runAgent({
    llm: deps.llm,
    system: STEP_SYSTEM,
    tools: mcpTools(deps.mcp),
    maxSteps: deps.maxSteps,
    task: [context ? `Test context:\n${context}\n` : '', `Step to perform:\n${instruction}`].join('\n'),
  });
}

/** Checks a natural-language expectation using observe-only tools. */
export function runAssertion(deps: StepAgentDeps, expectation: string): Promise<AgentResult> {
  return runAgent({
    llm: deps.llm,
    system: ASSERT_SYSTEM,
    tools: mcpTools(deps.mcp).filter((t) => READ_ONLY.has(t.name)),
    maxSteps: Math.min(deps.maxSteps, 8),
    task: `Expectation to verify on the current page:\n${expectation}`,
  });
}

/** Extracts a value from the page, e.g. "the order total". */
export async function runQuery(deps: StepAgentDeps, question: string): Promise<string> {
  const res = await runAgent({
    llm: deps.llm,
    system: ASSERT_SYSTEM.replace('Decide whether an expectation holds', 'Answer a question'),
    tools: mcpTools(deps.mcp).filter((t) => READ_ONLY.has(t.name)),
    maxSteps: Math.min(deps.maxSteps, 6),
    task: `Question about the current page:\n${question}\nPut ONLY the answer value in the finish "answer" field.`,
    finishSchema: { answer: { type: 'string', description: 'The extracted value, verbatim from the page.' } },
  });
  if (res.status !== 'passed') throw new Error(`ai.query failed: ${res.summary}`);
  return String(res.finishInput?.answer ?? '');
}
