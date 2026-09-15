import { env } from '../config/env';
import { AnthropicClient } from './anthropic';
import { ScriptedLlm, mock } from './mock';
import type { LlmClient } from './types';

export * from './types';
export { ScriptedLlm, mock } from './mock';

let override: LlmClient | undefined;

/** Lets tests inject a scripted client globally. */
export function setLlmOverride(client: LlmClient | undefined) {
  override = client;
}

export function createLlm(): LlmClient {
  if (override) return override;
  if (env.llmProvider === 'mock') {
    return new ScriptedLlm(() => mock.text('{"note":"LLM_PROVIDER=mock with no script"}'));
  }
  if (!env.anthropicApiKey) {
    throw new Error('ANTHROPIC_API_KEY is not set. Add it to .env or set LLM_PROVIDER=mock.');
  }
  return new AnthropicClient(env.anthropicApiKey, env.model, env.maxTokens);
}
