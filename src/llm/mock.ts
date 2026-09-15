import type { CompletionRequest, CompletionResponse, LlmClient } from './types';

export type ScriptFn = (req: CompletionRequest, turn: number) => CompletionResponse | Promise<CompletionResponse>;

/**
 * Deterministic stand-in for an LLM. Used by the framework's own tests so the
 * agent plumbing (MCP, healing, triage) is verified without network or API cost.
 */
export class ScriptedLlm implements LlmClient {
  readonly name = 'mock';
  readonly requests: CompletionRequest[] = [];
  private turn = 0;

  constructor(private readonly script: ScriptFn) {}

  async complete(req: CompletionRequest): Promise<CompletionResponse> {
    this.requests.push(structuredClone(req));
    return this.script(req, this.turn++);
  }
}

let seq = 0;
export const mock = {
  text: (text: string): CompletionResponse => ({ content: [{ type: 'text', text }], stopReason: 'end_turn' }),
  tool: (name: string, input: Record<string, unknown>, thought?: string): CompletionResponse => ({
    content: [
      ...(thought ? [{ type: 'text' as const, text: thought }] : []),
      { type: 'tool_use' as const, id: `toolu_mock_${++seq}`, name, input },
    ],
    stopReason: 'tool_use',
  }),
};
