import { defineConfig, devices } from '@playwright/test';
import { env } from './src/config/env';

const testAppPort = Number(process.env.TEST_APP_PORT ?? 4700);

export default defineConfig({
  timeout: 60_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  outputDir: 'test-results',
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['./src/reporters/triage-reporter.ts'],
  ],
  use: {
    baseURL: env.baseUrl,
    testIdAttribute: 'data-test',
    headless: env.headless,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: env.browserExecutablePath },
  },
  webServer: {
    command: 'npx tsx scripts/serve-test-app.ts',
    url: `http://127.0.0.1:${testAppPort}/health`,
    reuseExistingServer: !process.env.CI,
    env: { TEST_APP_PORT: String(testAppPort) },
  },
  projects: [
    {
      // Offline self-tests of the framework: scripted LLM, real MCP + browser, local app.
      name: 'framework',
      testDir: 'tests/framework',
      use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${testAppPort}`, testIdAttribute: 'data-testid' },
    },
    {
      // Classic page-object tests with self-healing locators.
      name: 'e2e',
      testDir: 'tests/e2e',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Natural-language tests driven through Playwright MCP (Chromium only; needs an API key).
      name: 'agentic',
      testDir: 'tests/agentic',
      timeout: 180_000,
      retries: 0,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Specs written by `npm run agent:generate`.
      name: 'generated',
      testDir: 'tests/generated',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
