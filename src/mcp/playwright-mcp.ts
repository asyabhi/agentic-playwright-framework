import path from 'node:path';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { ToolDefinition } from '../llm/types';
import { env } from '../config/env';
import { createLogger } from '../utils/logger';

const log = createLogger('mcp');
const require = createRequire(import.meta.url);

/**
 * Tools the agents are allowed to use. Anything that runs arbitrary code, or that
 * could close a browser shared with a running test, is left out on purpose.
 */
export const DEFAULT_ALLOWED_TOOLS = [
  'browser_navigate',
  'browser_navigate_back',
  'browser_snapshot',
  'browser_click',
  'browser_type',
  'browser_fill_form',
  'browser_select_option',
  'browser_press_key',
  'browser_hover',
  'browser_wait_for',
  'browser_handle_dialog',
  'browser_tabs',
  'browser_console_messages',
  'browser_network_requests',
];

export interface PlaywrightMcpOptions {
  /** Attach to an already running Chromium (e.g. the browser a test is using). */
  cdpEndpoint?: string;
  headless?: boolean;
  executablePath?: string;
  outputDir?: string;
  allowedTools?: string[];
  extraArgs?: string[];
}

export interface ToolCallResult {
  text: string;
  isError: boolean;
  /** Playwright code the MCP server reports having executed for this call. */
  code?: string;
}

/**
 * Thin client over the official Playwright MCP server (`@playwright/mcp`), spoken to over stdio.
 * The agents get the server's own tool schemas, so upgrading the server upgrades the agents.
 */
export class PlaywrightMcp {
  private constructor(
    private readonly client: Client,
    readonly tools: ToolDefinition[],
  ) {}

  static async connect(opts: PlaywrightMcpOptions = {}): Promise<PlaywrightMcp> {
    const cli = path.join(path.dirname(require.resolve('@playwright/mcp/package.json')), 'cli.js');
    const args = [cli, '--output-dir', opts.outputDir ?? path.join(env.artifactsDir, 'mcp-output')];
    if (opts.cdpEndpoint) {
      args.push('--cdp-endpoint', opts.cdpEndpoint);
    } else {
      args.push('--isolated');
      if (opts.headless ?? env.headless) args.push('--headless');
      const exe = opts.executablePath ?? env.browserExecutablePath;
      if (exe) args.push('--executable-path', exe);
    }
    args.push(...(opts.extraArgs ?? []));

    const transport = new StdioClientTransport({
      command: process.execPath,
      args,
      stderr: 'pipe',
      env: { ...process.env } as Record<string, string>,
    });
    const client = new Client({ name: 'agentic-playwright-framework', version: '1.0.0' });
    await client.connect(transport);

    const allowed = new Set(opts.allowedTools ?? DEFAULT_ALLOWED_TOOLS);
    const { tools } = await client.listTools();
    const defs = tools
      .filter((t) => allowed.has(t.name))
      .map((t) => ({
        name: t.name,
        description: t.description ?? '',
        inputSchema: t.inputSchema as Record<string, unknown>,
      }));
    log.debug(`connected (${opts.cdpEndpoint ? 'cdp' : 'standalone'}), ${defs.length} tools`);
    return new PlaywrightMcp(client, defs);
  }

  has(name: string): boolean {
    return this.tools.some((t) => t.name === name);
  }

  async call(name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
    if (!this.has(name)) return { text: `Tool "${name}" is not available to this agent.`, isError: true };
    try {
      const res = await this.client.callTool({ name, arguments: args });
      const blocks = (res.content ?? []) as Array<{ type: string; text?: string }>;
      const text = blocks
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text)
        .join('\n');
      const isError = Boolean(res.isError) || /^### Error/m.test(text);
      const code = /### Ran Playwright code\s*```(?:js|ts)?\s*([\s\S]*?)```/.exec(text)?.[1]?.trim();
      return { text, isError, code };
    } catch (err) {
      return { text: `MCP call failed: ${(err as Error).message}`, isError: true };
    }
  }

  async snapshot(): Promise<string> {
    return (await this.call('browser_snapshot', {})).text;
  }

  async close(): Promise<void> {
    await this.client.close().catch(() => undefined);
  }
}
