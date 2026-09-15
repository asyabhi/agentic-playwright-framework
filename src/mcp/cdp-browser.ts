import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  chromium,
  type BrowserContext,
  type BrowserContextOptions,
  type BrowserType,
  type LaunchOptions,
} from '@playwright/test';

export interface CdpBrowser {
  context: BrowserContext;
  endpoint: string;
  close(): Promise<void>;
}

async function readDevToolsPort(profileDir: string, timeoutMs = 15_000): Promise<number> {
  const file = path.join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) {
      const port = Number.parseInt(fs.readFileSync(file, 'utf8').split('\n')[0] ?? '', 10);
      if (port > 0) return port;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Chromium did not expose a DevTools port');
}

/**
 * Launches Chromium (with the project's own Playwright version) with a CDP port on a
 * free port, so Playwright MCP can attach to the exact same browser and tab.
 * Using our Playwright for the browser also avoids a second browser download for MCP.
 */
export async function launchCdpBrowser(
  opts: LaunchOptions & { profileDir?: string; browserType?: BrowserType; contextOptions?: BrowserContextOptions } = {},
): Promise<CdpBrowser> {
  const { profileDir: given, browserType = chromium, contextOptions, ...launch } = opts;
  const profileDir = given ?? fs.mkdtempSync(path.join(os.tmpdir(), 'agent-profile-'));
  const context = await browserType.launchPersistentContext(profileDir, {
    ...contextOptions,
    ...launch,
    args: [...(launch.args ?? []), '--remote-debugging-port=0'],
  });
  const port = await readDevToolsPort(profileDir);
  if (context.pages().length === 0) await context.newPage();
  return {
    context,
    endpoint: `http://127.0.0.1:${port}`,
    close: async () => {
      await context.close().catch(() => undefined);
      if (!given) fs.rmSync(profileDir, { recursive: true, force: true });
    },
  };
}
