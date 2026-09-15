import Anthropic from '@anthropic-ai/sdk';
import type { ChatMessage, CompletionRequest, CompletionResponse, LlmClient, ToolDefinition } from './types';

/** JSON-schema keys the Messages API does not need; MCP servers often include them. */
function cleanSchema(schema: Record<string, unknown>): Anthropic.Tool.InputSchema {
  const { $schema: _ignored, ...rest } = schema;
  return { type: 'object', ...rest } as Anthropic.Tool.InputSchema;
}

const toTool = (t: ToolDefinition): Anthropic.Tool => ({
  name: t.name,
  description: t.description,
  input_schema: cleanSchema(t.inputSchema),
});

function toParam(m: ChatMessage): Anthropic.MessageParam {
  if (typeof m.content === 'string') return { role: m.role, content: m.content };
  return {
    role: m.role,
    content: m.content.map((b) => {
      switch (b.type) {
        case 'text':
          return { type: 'text', text: b.text };
        case 'tool_use':
          return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
        case 'tool_result':
          return { type: 'tool_result', tool_use_id: b.toolUseId, content: b.content, is_error: b.isError };
      }
    }) as Anthropic.ContentBlockParam[],
  };
}

export class AnthropicClient implements LlmClient {
  readonly name = 'anthropic';
  private readonly sdk: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
    private readonly defaultMaxTokens: number,
  ) {
    this.sdk = new Anthropic({ apiKey, maxRetries: 3 });
  }

  async complete(req: CompletionRequest): Promise<CompletionResponse> {
    const res = await this.sdk.messages.create({
      model: this.model,
      max_tokens: req.maxTokens ?? this.defaultMaxTokens,
      system: req.system,
      messages: req.messages.map(toParam),
      ...(req.tools?.length ? { tools: req.tools.map(toTool) } : {}),
      ...(req.forceTool ? { tool_choice: { type: 'tool', name: req.forceTool } } : {}),
    });
    const content: CompletionResponse['content'] = [];
    for (const b of res.content) {
      if (b.type === 'text') content.push({ type: 'text', text: b.text });
      else if (b.type === 'tool_use')
        content.push({ type: 'tool_use', id: b.id, name: b.name, input: b.input as Record<string, unknown> });
    }
    return {
      content,
      stopReason: res.stop_reason ?? 'unknown',
      usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
    };
  }
}
