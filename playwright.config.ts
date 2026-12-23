import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import { env } from './src/config/env';
import { loadProfile } from './src/config/profile';

const profile = loadProfile();
const CI = !!process.env.CI;
const crossBrowser = process.env.CROSS_BROWSER === '1';
const visual = process.env.VISUAL === '1';
const testAppPort = Number(process.env.TEST_APP_PORT ?? 4700);
const demoPort = Number(new URL(profile.appUrl).port || 4800);
const saucedemoUrl = process.env.SAUCEDEMO_URL ?? 'https://www.saucedemo.com';
const STANDARD_USER_STATE = '.auth/standard-user.json';

// node:sqlite prints an experimental warning in every worker; keep logs clean.
process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, '--disable-warning=ExperimentalWarning'].filter(Boolean).join(' ');

const fullstackUse = { baseURL: profile.appUrl, testIdAttribute: 'data-test' };

const uiBrowsers = [
  { name: 'ui-chromium', device: devices['Desktop Chrome'] },
  ...(crossBrowser
    ? [
        { name: 'ui-firefox', device: devices['Desktop Firefox'] },
        { name: 'ui-webkit', device: devices['Desktop Safari'] },
        { name: 'ui-mobile', device: devices['Pixel 7'] },
      ]
    : []),
];

const webServer: PlaywrightTestConfig['webServer'] = [
  {
    command: 'npx tsx scripts/serve-test-app.ts',
    url: `http://127.0.0.1:${testAppPort}/health`,
    reuseExistingServer: !CI,
    env: { TEST_APP_PORT: String(testAppPort) },
  },
];
if (profile.startLocalServers) {
  webServer.push({
    command: 'node --disable-warning=ExperimentalWarning --import tsx demo-app/src/server.ts',
    url: `${profile.apiUrl}/health`,
    reuseExistingServer: !CI,
    env: {
      DEMO_APP_PORT: String(demoPort),
      DEMO_DB_PATH: profile.dbUrl.replace(/^sqlite:/, ''),
      DEMO_DB_RESET: '1',
      DEMO_TEST_HOOKS: '1',
    },
  });
}

export default defineConfig({
  timeout: 60_000,
  expect: { timeout: 7_000, toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' } },
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  outputDir: 'test-results',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{testFilePath}/{arg}{ext}',
  // Visual tests only run where baselines are managed (VISUAL=1).
  grepInvert: visual ? undefined : /@visual/,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['allure-playwright', { resultsDir: 'allure-results' }],
    ...(CI ? ([['blob'], ['github']] as const) : []),
    ['./src/reporters/triage-reporter.ts'],
    ['./src/reporters/usage-reporter.ts'],
  ],
  use: {
    headless: env.headless,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: CI ? 'retain-on-failure' : 'off',
    launchOptions: { executablePath: env.browserExecutablePath },
  },
  webServer,
  projects: [
    // ---- Full stack (bundled demo shop, or TEST_ENV=qa|uat) ----
    { name: 'setup', testDir: 'tests/setup', testMatch: /.*\.setup\.ts/, use: fullstackUse },
    { name: 'api', testDir: 'tests/fullstack/api', use: fullstackUse },
    ...uiBrowsers.map((b) => ({
      name: b.name,
      testDir: 'tests/fullstack/ui',
      dependencies: ['setup'],
      use: { ...b.device, ...fullstackUse, storageState: STANDARD_USER_STATE },
    })),
    {
      name: 'nonfunctional',
      testDir: 'tests/fullstack/nonfunctional',
      testIgnore: /performance\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], ...fullstackUse, storageState: STANDARD_USER_STATE },
    },
    {
      // Timing budgets are meaningless while other suites load the server, so this
      // project runs after them, on a single worker.
      name: 'perf',
      testDir: 'tests/fullstack/nonfunctional',
      testMatch: /performance\.spec\.ts/,
      dependencies: ['setup', 'api', ...uiBrowsers.map((b) => b.name), 'nonfunctional'],
      workers: 1,
      use: { ...devices['Desktop Chrome'], ...fullstackUse, storageState: STANDARD_USER_STATE },
    },

    // ---- Framework self-tests (offline, scripted LLM) ----
    {
      name: 'framework',
      testDir: 'tests/framework',
      use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${testAppPort}`, testIdAttribute: 'data-testid' },
    },

    // ---- Public demo (saucedemo.com) ----
    {
      name: 'e2e',
      testDir: 'tests/e2e',
      use: { ...devices['Desktop Chrome'], baseURL: saucedemoUrl, testIdAttribute: 'data-test' },
    },

    // ---- AI-driven (needs ANTHROPIC_API_KEY; Chromium only) ----
    {
      name: 'agentic',
      testDir: 'tests/agentic',
      timeout: 180_000,
      retries: 0,
      use: { ...devices['Desktop Chrome'], baseURL: saucedemoUrl, testIdAttribute: 'data-test' },
    },
    { name: 'generated', testDir: 'tests/generated', use: { ...devices['Desktop Chrome'], testIdAttribute: 'data-test' } },
  ],
});
