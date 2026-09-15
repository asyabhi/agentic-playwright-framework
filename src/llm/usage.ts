import type { LlmClient } from './types';

export interface Usage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

/** Estimated USD per million tokens. Override for your model/contract. */
const PRICE_IN = Number(process.env.AGENT_PRICE_IN_PER_MTOK ?? 3);
const PRICE_OUT = Number(process.env.AGENT_PRICE_OUT_PER_MTOK ?? 15);

export const estimateUsd = (u: Usage) => (u.inputTokens * PRICE_IN + u.outputTokens * PRICE_OUT) / 1_000_000;

export const formatUsage = (u: Usage) =>
  `${u.calls} call(s), ${u.inputTokens} in / ${u.outputTokens} out tokens, ~$${estimateUsd(u).toFixed(4)}`;

/** Wraps a client and counts tokens for every call it makes. */
export function trackUsage(client: LlmClient): { client: LlmClient; usage: Usage } {
  const usage: Usage = { calls: 0, inputTokens: 0, outputTokens: 0 };
  return {
    usage,
    client: {
      name: client.name,
      async complete(req) {
        const res = await client.complete(req);
        usage.calls++;
        usage.inputTokens += res.usage?.inputTokens ?? 0;
        usage.outputTokens += res.usage?.outputTokens ?? 0;
        return res;
      },
    },
  };
}
