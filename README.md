# Agentic Full-Stack Test Framework

A Playwright + TypeScript framework for testing a web app across **UI, API and database**, including non-functional checks. It has AI agents built in: Claude does the reasoning, and **Playwright MCP** drives the browser.

It ships with a small **demo shop** (browser UI, REST API and SQLite database) so every layer runs offline and in CI. To test your own system, point the environment profile at it.

## What's covered

| Layer             | What you get                                                                                                                                                                                                                     | Where                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **UI**            | Page objects, self-healing locators, login-once session reuse, per-test signed-in users, network mocking (stub, patch, fail, HAR)                                                                                                | `pages/`, `src/fixtures/`, `src/mocks/`         |
| **API**           | Typed client, zod contracts on every response, status checks, timing, request logs attached on failure                                                                                                                           | `src/api/`                                      |
| **Database**      | `DbClient` for SQLite (built in) and Postgres (`npm i pg`), named queries, cleanup                                                                                                                                               | `src/db/`                                       |
| **Test data**     | Faker factories with a replayable seed, test-owned users and products (so parallel tests can't interfere), data-driven matrices                                                                                                  | `src/data/`                                     |
| **Accessibility** | axe-core WCAG 2.1 AA scans                                                                                                                                                                                                       | `src/checks/a11y.ts`                            |
| **Visual**        | `toHaveScreenshot` with masking, baselines from a pinned container                                                                                                                                                               | `tests/fullstack/nonfunctional/visual.spec.ts`  |
| **Performance**   | API p50/p95 latency, page timings and LCP, page weight, concurrency/overselling check, budgets per environment                                                                                                                   | `src/checks/performance.ts`                     |
| **Security**      | Security headers, cookie flags, injection probes, malformed/oversized bodies, forged/expired tokens, no leaked internals, XSS rendering                                                                                          | `src/checks/security.ts`                        |
| **Environments**  | `TEST_ENV=local\|qa\|uat` profiles, with `APP_URL`/`API_URL`/`DB_URL` overrides                                                                                                                                                  | `config/environments/`                          |
| **Coverage**      | Tags (`@smoke @api @ui @a11y @perf @security @visual @critical`); Chromium by default, plus Firefox, WebKit and mobile with `CROSS_BROWSER=1`                                                                                    | `playwright.config.ts`                          |
| **AI agents**     | Plain-English steps, self-healing, failure triage, test generation, token/cost tracking                                                                                                                                          | `src/agents/`, `src/healing/`, `src/reporters/` |
| **Quality**       | Strict TypeScript, ESLint (typescript-eslint and eslint-plugin-playwright), Prettier, husky with lint-staged                                                                                                                     | `eslint.config.mjs`                             |
| **CI**            | Quality gate, 2 sharded full-stack jobs merged into one report, JUnit, AI triage in the job summary, nightly cross-browser and visual run in a pinned container, Slack alert on failure, AI test-generation workflow, Dockerfile | `.github/workflows/`, `Dockerfile`              |

## Quick start

```bash
npm ci
npx playwright install --with-deps chromium
cp .env.example .env            # ANTHROPIC_API_KEY is only needed for the AI features

npm test                        # full stack + framework self-tests (starts the demo shop)
npm run verify                  # typecheck + lint + tests
```

Useful commands:

| Command                                  | Runs                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run test:api` / `test:ui`           | one layer                                                                    |
| `npm run test:smoke`                     | everything tagged `@smoke`                                                   |
| `npm run test:nonfunctional`             | a11y, security and performance                                               |
| `npm run test:cross-browser`             | UI on Chromium, Firefox, WebKit and Pixel 7 (install those browsers first)   |
| `npm run test:visual`                    | visual regression (see "Visual baselines" below)                             |
| `npm run test:agentic`                   | AI tests (needs the API key)                                                 |
| `npm run demo:start`                     | the demo shop on http://127.0.0.1:4800 (user `standard_user` / `Secret123!`) |
| `npm run agent:generate -- --goal "..."` | generate a spec with AI                                                      |
| `TEST_ENV=qa npm test`                   | run against another environment                                              |

## Writing a full-stack test

```ts
import { test, expect } from '../../../src/fixtures/fullstack';

test('a new customer buys a product', { tag: '@smoke' }, async ({ userPage, shop, userApi, db, makeProduct }) => {
  const item = await makeProduct({ stock: 5 }); // test-owned data: no clashes with parallel tests

  await shop.catalog.open(); // UI (already signed in via API)
  await shop.catalog.add(item.sku);
  await shop.header.openCart();
  await shop.cart.checkout();
  await shop.checkout.fill({ firstName: 'Thandi', lastName: 'Nkosi', postalCode: '2196' });
  const orderId = await shop.checkout.placeOrder();

  expect((await userApi.order(orderId!)).status).toBe('PLACED'); // API
  expect(await db.stockOf(item.sku)).toBe(4); // DB
});
```

Fixtures (`src/fixtures/fullstack.ts`):

| Fixture       | What it is                                                                           |
| ------------- | ------------------------------------------------------------------------------------ |
| `api`         | anonymous `ShopApi`                                                                  |
| `user`        | fresh user for this test, deleted afterwards                                         |
| `userApi`     | `ShopApi` logged in as `user`                                                        |
| `userPage`    | browser page signed in as `user` (login done via API)                                |
| `page`        | signed in as the shared read-only `standard_user` (from `tests/setup/auth.setup.ts`) |
| `makeProduct` | creates products owned by this test                                                  |
| `db`          | `ShopDb` named queries; the test is skipped when the environment has no DB access    |
| `shop`        | page objects                                                                         |
| `a11y`        | `a11y(page)` runs an axe scan                                                        |
| `healer`      | self-healing locator resolution                                                      |
| `ai`          | from `agenticTest`: `ai.step / ai.expect / ai.query`                                 |

Rules the suite follows:

- **Set up through the API, assert through every layer.** Use the UI only for the behaviour under test.
- **Never share mutable data.** Use `user` and `makeProduct`; the shared `standard_user` is read-only.
- **Validate every API response against a contract** (`schema:`), not just its status.
- **Poll, don't sleep.** Use web-first assertions or `expect.poll`; lint forbids `waitForTimeout`.

## AI agents

| Agent                 | Use                                                                                                                                                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plain-English steps   | `await ai.step('Add the two cheapest products to the cart')`. MCP attaches over CDP to the test's own browser, so AI steps and normal assertions share one tab (see `tests/agentic/demo-shop.spec.ts`).                                                         |
| Self-healing locators | Page objects resolve elements through `this.el({ key, description, selector })`. Fixes are checked for a single match, cached, annotated on the test, and logged to `agent-artifacts/healing/healed-locators.json`. `HEALING_MODE=report` flags without fixing. |
| Failure triage        | Runs after every run, including merged CI shards. Output goes to `agent-artifacts/triage/triage-report.md` and the job summary. Falls back to rules when no key is set.                                                                                         |
| Test generation       | `npm run agent:generate -- --goal "..." --url ...`. It explores the journey, records the code MCP ran, writes a spec, then runs and repairs it.                                                                                                                 |
| Cost tracking         | Token usage per test is annotated on the test; the run total goes to `agent-artifacts/usage/summary.json`.                                                                                                                                                      |

Safety defaults: agents get an allow-list of MCP tools (no code execution, no `browser_close`). `ai.expect` and `ai.query` get observe-only tools. Healed locators are stored as data, never evaluated as code. Generated specs are marked for review.

## Environments

`config/environments/<name>.json`:

```json
{
  "appUrl": "...",
  "apiUrl": "...",
  "dbUrl": "sqlite:... | postgres://... | \"\"",
  "testHooks": true,
  "startLocalServers": false,
  "budgets": { "apiP95Ms": 800, "pageLoadMs": 4000 }
}
```

- `testHooks: false` (e.g. UAT) automatically skips tests that need to create users or products.
- An empty `dbUrl` skips DB assertions.
- Keep secrets out of these files; use `DB_URL` / `APP_URL` / `API_URL` in CI.

The demo shop exposes `/api/test/*` hooks only when `DEMO_TEST_HOOKS=1`. Your own system needs equivalent seeding endpoints, or seeding through `DbClient`.

## Reports

Every run writes a Playwright HTML report, a JUnit file and raw Allure results.

```bash
npm run report               # Playwright HTML report
npm run report:allure        # build the Allure report from allure-results/
npm run report:allure:open   # open it
```

Allure results add up over local runs, so delete `allure-results/` first when you want a report on one run. Both pipelines collect the results from every shard into one Allure report.

`allure-playwright` stays on 3.11 because 3.12 and later need Playwright 1.62 or newer.

## Azure DevOps

`azure-pipelines.yml` runs the same checks as the GitHub Actions CI: quality gate, two shards, then one merged report. It runs on pull requests to `main`, every Monday, or by hand with a choice of suite (`all`, `smoke`) and environment (`local`, `qa`, `uat`). The AI tests run only in GitHub Actions.

## Visual baselines

Screenshots differ between operating systems and browser builds, so baselines are only made in the pinned image (`mcr.microsoft.com/playwright:v1.56.1-noble`):

- run the **Nightly regression** workflow with `update_visual_baselines`, download the `visual-baselines` artifact and commit it, **or**
- `docker build -t shop-tests . && docker run --rm -e VISUAL=1 -v "$PWD/tests:/work/tests" shop-tests npx playwright test --project=nonfunctional --grep @visual --update-snapshots`

Keep the image tag in sync with `@playwright/test`.

## Project layout

```
config/environments/   local | qa | uat profiles
demo-app/              system under test: express + node:sqlite + vanilla UI
pages/                 shop/ and saucedemo/ page objects
src/
  api/                 HttpClient, ShopApi, zod contracts
  db/                  DbClient (sqlite, postgres), ShopDb queries
  data/                faker factories
  mocks/               route stubs, patches, failures, HAR
  checks/              a11y, performance, security helpers
  fixtures/            test, agenticTest (index.ts) and full-stack fixtures
  agent/ agents/ llm/ mcp/ healing/   AI layer
  reporters/           triage and LLM-usage reporters
tests/
  setup/               login-once session
  fullstack/api|ui|nonfunctional
  framework/           offline self-tests of the AI layer
  e2e/ agentic/ generated/
```

## Not included (add as needed)

- **Load testing:** the perf project is a budget guard, not a load test. Use k6 or Artillery for load.
- **Full DAST:** the security baseline doesn't replace an OWASP ZAP scan. Run ZAP against the demo app in CI.
- **Contract testing between services** (Pact): the zod contracts only cover the consumer side.
- **Test-management sync** (Xray/Zephyr): use the JUnit output at `test-results/junit.xml`.
- **Postgres adapter:** written, but only exercised when a profile points at Postgres (`npm i pg`).
