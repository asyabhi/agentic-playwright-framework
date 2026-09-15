# Agentic Playwright Framework

A Playwright + TypeScript test framework with four AI agents built in. Claude does the reasoning, and the official **Playwright MCP** server does the browser work.

| Agent | What it does | Where |
| --- | --- | --- |
| **Natural-language steps** | `await ai.step('Add the backpack to the cart')` drives the test's own tab through Playwright MCP. `ai.expect()` and `ai.query()` check and read the page. | `src/fixtures`, `src/agents/step-agent.ts` |
| **Self-healing locators** | When a selector breaks, the agent reads the ARIA snapshot and suggests replacement locators. Each suggestion is checked for a single match, cached, and **annotated on the test** so a heal never passes silently. | `src/healing` |
| **Failure triage** | A reporter sorts each failure into `PRODUCT_BUG`, `LOCATOR_DRIFT`, `FLAKY`, `ENVIRONMENT`, `TEST_DATA`, `TEST_BUG` or `UNKNOWN`, with a root cause and a fix. Without an API key, it falls back to rules. | `src/reporters`, `src/agents/triage-agent.ts` |
| **Test generation** | Explores a journey with MCP and records the Playwright code MCP ran. It then writes a spec, runs it, and repairs it until it passes. | `src/agents/test-generator.ts`, `npm run agent:generate` |

## How it fits together

```
 Playwright test ──page──┐
                         ▼
        Chromium (persistent context, --remote-debugging-port=0)
                         ▲
   Playwright MCP ──CDP──┘   ◄── tool calls ──  agent loop  ◄──►  Claude
   (@playwright/mcp, stdio)                    (src/agent)       (src/llm)
```

The key design choice is that **MCP attaches to the browser the test already uses**. It connects over CDP, so AI steps and ordinary `expect(page)` assertions act on the same tab. This lets you mix them, keeping cheap, deterministic Playwright checks as guard rails around AI actions. The browser comes from the project's own Playwright install, so MCP never downloads a second browser.

Safety defaults:

- Agents only get an allow-list of MCP tools (`DEFAULT_ALLOWED_TOOLS`). Arbitrary code execution tools and `browser_close` are excluded.
- `ai.expect` / `ai.query` only get observe-only tools.
- Healed locators are data (`{strategy, role, name}`), not generated code, and are never passed to `eval`.
- Generated specs carry an "AI-generated, review before relying on it" header.

## Quick start

```bash
npm ci
npx playwright install --with-deps chromium
cp .env.example .env        # add ANTHROPIC_API_KEY

npm run test:framework      # offline self-tests: scripted LLM, real MCP + browser
npm run test:e2e            # Sauce Demo page-object suite with self-healing
npm run test:agentic        # plain-English tests (needs the API key)
```

Generate a test:

```bash
npm run agent:generate -- --goal "log in as standard_user, sort by price high to low, add the most expensive item to the cart and check out"
npm run test:generated
```

Re-run triage on the last run's failures (for example, after adding a key):

```bash
npm run agent:triage
```

## Writing tests

**Classic, with healing.** Page objects resolve elements through `this.el({...})`:

```ts
await (await this.el({
  key: 'Login.submit',                       // cache key
  description: 'Login submit button',        // what the healer looks for
  selector: '[data-test="login-button"]',    // primary selector
})).click();
```

**Agentic.** Use `agenticTest` (Chromium only):

```ts
import { agenticTest as test, expect } from '../../src/fixtures';

test('checkout', async ({ page, ai }) => {
  ai.setContext('Credentials: standard_user / secret_sauce');
  await page.goto('/');
  await ai.step('Log in and add the cheapest product to the cart');
  await expect(page.getByTestId('shopping-cart-badge')).toHaveText('1'); // guard rail
  const total = await ai.query('What is the order total?');
  await ai.expect('A tax line is shown');
});
```

Each AI call is a boxed `test.step`, and its full trace (thoughts, tool calls, Playwright code) is attached to the HTML report.

## Outputs

| Path | Contents |
| --- | --- |
| `playwright-report/` | HTML report with agent traces attached |
| `agent-artifacts/triage/triage-report.md` | Triage table (also written to the GitHub job summary) |
| `agent-artifacts/healing/healed-locators.json` | Every heal: original selector, replacement, reason, hits |
| `tests/generated/` | Generated specs |

## Configuration

See [`.env.example`](.env.example). The most useful settings:

- `HEALING_MODE`: `heal` (default), `report` (flag the broken selector but let the test fail) or `off`. `report` is a good fit for main-branch CI.
- `AGENT_MODEL`, `AGENT_MAX_STEPS`: model and step budget per AI call.
- `LLM_PROVIDER=mock`: no network. The framework tests inject scripted models via fixtures.

To use another LLM, implement `LlmClient` (`src/llm/types.ts`, one `complete()` method) and return it from `createLlm()`.

## Projects

| Project | Target | Needs a key |
| --- | --- | --- |
| `framework` | local `test-app/` (started automatically) | no |
| `e2e` | saucedemo.com | only for the live healing demo |
| `agentic` | saucedemo.com | yes (skipped without one) |
| `generated` | whatever you generated | no |

## Layout

```
src/
  agent/        agent loop, prompts, MCP tool adapter
  agents/       step, triage and generator agents
  cli/          generate / triage entry points
  config/       typed env
  fixtures/     test (healer) and agenticTest (ai) fixtures
  healing/      self-healer, locator specs, healing store
  llm/          provider-neutral types, Anthropic client, scripted mock
  mcp/          Playwright MCP client, CDP browser launcher
  reporters/    triage reporter
pages/          Sauce Demo page objects
tests/          framework | e2e | agentic | generated
test-app/       offline app for framework tests
```

## Cost and reliability notes

- Keep AI steps coarse ("log in and add two items"), and use plain Playwright for assertions that matter.
- `agentic` has `retries: 0`, so a flaky model shows up as a failure instead of being hidden.
- Review `healed-locators.json` and move the fixes into page objects. The cache is a safety net, not the source of truth.
