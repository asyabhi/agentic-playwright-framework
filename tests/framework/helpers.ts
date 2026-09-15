import type { CompletionRequest } from '../../src/llm';

/** Text of the most recent tool result the agent received. */
export function lastToolOutput(req: CompletionRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const c = req.messages[i].content;
    if (typeof c === 'string') continue;
    const r = c.filter((b) => b.type === 'tool_result');
    if (r.length) return r.map((b) => (b.type === 'tool_result' ? b.content : '')).join('\n');
  }
  return '';
}

/** Find an element ref in an MCP snapshot, e.g. refFor(text, 'button "Log in"'). */
export function refFor(snapshot: string, element: string): string {
  const escaped = element.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`${escaped}[^\\n]*?\\[ref=(\\w+)\\]`).exec(snapshot);
  if (!m) throw new Error(`No ref for ${element} in snapshot:\n${snapshot}`);
  return m[1];
}
