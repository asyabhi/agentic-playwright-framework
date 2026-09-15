// Used by `playwright merge-reports` in CI to combine shard results.
export default {
  testDir: '.',
  reporter: [
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['./src/reporters/triage-reporter.ts'],
    ['./src/reporters/usage-reporter.ts'],
  ],
};
