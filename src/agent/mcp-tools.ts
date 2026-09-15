import type { PlaywrightMcp } from '../mcp/playwright-mcp';
import type { AgentTool } from './agent-loop';

/** Expose Playwright MCP tools to the agent loop. */
export const mcpTools = (mcp: PlaywrightMcp): AgentTool[] =>
  mcp.tools.map((t) => ({ ...t, handler: (input) => mcp.call(t.name, input) }));
