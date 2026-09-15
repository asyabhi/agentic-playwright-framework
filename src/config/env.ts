import 'dotenv/config';

export type LlmProvider = 'anthropic' | 'mock';
export type HealingMode = 'off' | 'report' | 'heal';

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

/** Central, typed view of every environment knob the framework reads. */
export const env = {
  baseUrl: process.env.BASE_URL ?? process.env.SAUCEDEMO_URL ?? 'https://www.saucedemo.com',
  llmProvider: (process.env.LLM_PROVIDER ?? 'anthropic') as LlmProvider,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '',
  model: process.env.AGENT_MODEL ?? 'claude-sonnet-4-5',
  maxTokens: int('AGENT_MAX_TOKENS', 4096),
  maxSteps: int('AGENT_MAX_STEPS', 25),
  healingMode: (process.env.HEALING_MODE ?? 'heal') as HealingMode,
  healingProbeTimeoutMs: int('HEALING_PROBE_TIMEOUT_MS', 3000),
  triageEnabled: (process.env.TRIAGE_ENABLED ?? 'true') !== 'false',
  headless: (process.env.HEADLESS ?? 'true') !== 'false',
  /** Optional: point Playwright MCP at a specific Chromium binary (useful in CI images). */
  browserExecutablePath: process.env.PW_EXECUTABLE_PATH || undefined,
  cdpBasePort: int('AGENT_CDP_BASE_PORT', 9320),
  artifactsDir: process.env.AGENT_ARTIFACTS_DIR ?? 'agent-artifacts',
};

/** True when a real LLM can be called (or the mock provider is selected). */
export function llmAvailable(): boolean {
  return env.llmProvider === 'mock' || Boolean(env.anthropicApiKey);
}
