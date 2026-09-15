import type { ChatMessage, ContentBlock, LlmClient, ToolDefinition, ToolUseBlock } from '../llm/types';
import { textOf, toolUsesOf } from '../llm/types';
import { truncate } from '../utils/fs';
import { createLogger } from '../utils/logger';

const log = createLogger('agent');

export interface AgentTool extends ToolDefinition {
  handler: (input: Record<string, unknown>) => Promise<{ text: string; isError?: boolean; code?: string }>;
}

export interface TraceEntry {
  step: number;
  thought?: string;
  tool: string;
  input: Record<string, unknown>;
  isError: boolean;
  output: string;
  code?: string;
}

export interface AgentResult {
  status: 'passed' | 'failed' | 'incomplete';
  summary: string;
  trace: TraceEntry[];
  /** Playwright code emitted by MCP, in execution order (successful calls only). */
  code: string[];
  finishInput?: Record<string, unknown>;
}

export interface RunAgentOptions {
  llm: LlmClient;
  system: string;
  task: string;
  tools: AgentTool[];
  maxSteps: number;
  /** Extra properties merged into the built-in `finish` tool schema. */
  finishSchema?: Record<string, unknown>;
  /** Max characters of a tool result fed back to the model. */
  maxToolOutputChars?: number;
}

export const FINISH_TOOL = 'finish';

/**
 * Generic observe → think → act loop. The model calls tools until it calls `finish`
 * or runs out of steps. Every call is recorded so it can be attached to the test report.
 */
export async function runAgent(opts: RunAgentOptions): Promise<AgentResult> {
  const finish: ToolDefinition = {
    name: FINISH_TOOL,
    description: 'Call exactly once when the task is complete or cannot be completed.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['passed', 'failed'], description: 'passed = task achieved / assertion holds' },
        summary: { type: 'string', description: 'One or two sentences of evidence for the status.' },
        ...(opts.finishSchema ?? {}),
      },
      required: ['status', 'summary'],
    },
  };
  const toolDefs: ToolDefinition[] = [
    ...opts.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    finish,
  ];
  const byName = new Map(opts.tools.map((t) => [t.name, t]));
  const messages: ChatMessage[] = [{ role: 'user', content: opts.task }];
  const trace: TraceEntry[] = [];
  const code: string[] = [];
  const maxOut = opts.maxToolOutputChars ?? 12_000;

  for (let step = 1; step <= opts.maxSteps; step++) {
    const res = await opts.llm.complete({ system: opts.system, messages, tools: toolDefs });
    const uses = toolUsesOf(res);
    const thought = textOf(res) || undefined;
    messages.push({ role: 'assistant', content: res.content });

    if (uses.length === 0) {
      // Model answered in prose; nudge it back to the protocol.
      messages.push({ role: 'user', content: `Continue using tools. Call "${FINISH_TOOL}" when done.` });
      continue;
    }

    const results: ContentBlock[] = [];
    for (const use of uses) {
      if (use.name === FINISH_TOOL) {
        const status = use.input.status === 'passed' ? 'passed' : 'failed';
        const summary = String(use.input.summary ?? '');
        trace.push({ step, thought, tool: FINISH_TOOL, input: use.input, isError: false, output: summary });
        log.info(`finish(${status}): ${summary}`);
        return { status, summary, trace, code, finishInput: use.input };
      }
      const out = await execute(byName, use);
      log.debug(`step ${step} ${use.name} ${out.isError ? 'ERROR' : 'ok'}`);
      trace.push({
        step,
        thought,
        tool: use.name,
        input: use.input,
        isError: !!out.isError,
        output: truncate(out.text, 2000),
        code: out.code,
      });
      if (out.code && !out.isError) code.push(out.code);
      results.push({ type: 'tool_result', toolUseId: use.id, content: truncate(out.text, maxOut), isError: out.isError });
    }
    messages.push({ role: 'user', content: results });
  }

  return { status: 'incomplete', summary: `Agent did not finish within ${opts.maxSteps} steps.`, trace, code };
}

async function execute(tools: Map<string, AgentTool>, use: ToolUseBlock) {
  const tool = tools.get(use.name);
  if (!tool) return { text: `Unknown tool "${use.name}".`, isError: true };
  try {
    return await tool.handler(use.input);
  } catch (err) {
    return { text: `Tool threw: ${(err as Error).message}`, isError: true };
  }
}

export function formatTrace(result: AgentResult): string {
  const lines = result.trace.map((t) => {
    const head = `#${t.step} ${t.tool}(${JSON.stringify(t.input)})${t.isError ? '  ✗' : ''}`;
    return [t.thought ? `  💭 ${t.thought}` : '', head, t.code ? `  ↳ ${t.code.replace(/\n/g, '\n    ')}` : '']
      .filter(Boolean)
      .join('\n');
  });
  return [`status: ${result.status}`, `summary: ${result.summary}`, '', ...lines].join('\n');
}
