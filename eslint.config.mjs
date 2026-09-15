import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';

export default tseslint.config(
  { ignores: ['node_modules', 'test-results', 'playwright-report', 'agent-artifacts', 'demo-app/public', 'test-app'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: { allowDefaultProject: ['*.mjs'] }, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['tests/**/*.ts'],
    ...playwright.configs['flat/recommended'],
    settings: { playwright: { globalAliases: { test: ['passing', 'failing', 'setup'] } } },
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-force-option': 'error',
      'playwright/no-focused-test': 'error',
      'playwright/prefer-web-first-assertions': 'error',
      // Assertions often live in page objects / helpers; ApiClient calls assert via `expectStatus`.
      'playwright/expect-expect': [
        'warn',
        {
          assertFunctionNames: ['checkA11y', 'a11y', 'expectCartCount', 'expectError', 'placeOrder'],
          assertFunctionPatterns: ['^(get|post|delete|expect)$'] /* api.get(..., { expectStatus }), ai.expect() */,
        },
      ],
      'playwright/no-skipped-test': ['warn', { allowConditional: true }],
      // Data-driven loops generate tests on purpose.
      'playwright/valid-title': 'off',
      'playwright/no-conditional-in-test': 'off',
    },
  },
  {
    // Fixture callbacks use Playwright's required `{}` destructuring.
    files: ['src/fixtures/**/*.ts'],
    rules: { 'no-empty-pattern': 'off' },
  },
);
