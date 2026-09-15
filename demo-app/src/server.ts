import { createApp } from './app';

const port = Number(process.env.DEMO_APP_PORT ?? 4800);
const { app } = createApp({
  dbPath: process.env.DEMO_DB_PATH ?? 'demo-app/data/shop.db',
  resetDb: process.env.DEMO_DB_RESET === '1',
  testHooks: process.env.DEMO_TEST_HOOKS === '1',
  latencyMs: Number(process.env.DEMO_LATENCY_MS ?? 0),
});

app.listen(port, '127.0.0.1', () => console.log(`demo shop on http://127.0.0.1:${port}`));
