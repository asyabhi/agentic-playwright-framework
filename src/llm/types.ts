/**
 * Provider-neutral message model. It mirrors the tool-use shape most LLM APIs share,
 * so agents never import a vendor SDK directly.
 */
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type TextBlock = { type: 'text'; text: string };
export type ToolUseBlock = { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };
export type ToolResultBlock = { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean };
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

export interface CompletionRequest {
  system: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  /** Force the model to call this tool (structured output). */
  forceTool?: string;
  maxTokens?: number;
}

export interface CompletionResponse {
  content: Array<TextBlock | ToolUseBlock>;
  stopReason: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface LlmClient {
  readonly name: string;
  complete(req: CompletionRequest): Promise<CompletionResponse>;
}

export const textOf = (r: CompletionResponse) =>
  r.content
    .filter((b): b is TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n');

export const toolUsesOf = (r: CompletionResponse) => r.content.filter((b): b is ToolUseBlock => b.type === 'tool_use');
