import { test, expect } from '@playwright/test';
import { runAgent, type AgentTool } from '../../src/agent/agent-loop';
import { ScriptedLlm, mock } from '../../src/llm';

const echo: AgentTool = {
  name: 'echo',
  description: 'echo input',
  inputSchema: { type: 'object', properties: { value: { type: 'string' } } },
  handler: async (i) => ({ text: `echo:${i.value}`, code: `await page.echo(${JSON.stringify(i.value)});` }),
};

test.describe('agent loop', () => {
  test('runs tools, records code, and stops on finish', async () => {
    const llm = new ScriptedLlm(
      (_req, turn) =>
        [mock.tool('echo', { value: 'a' }, 'thinking'), mock.tool('finish', { status: 'passed', summary: 'done' })][turn],
    );
    const r = await runAgent({ llm, system: 's', task: 't', tools: [echo], maxSteps: 5 });
    expect(r.status).toBe('passed');
    expect(r.code).toEqual(['await page.echo("a");']);
    expect(r.trace.map((t) => t.tool)).toEqual(['echo', 'finish']);
    // the model saw the tool output on its second turn
    expect(JSON.stringify(llm.requests[1].messages)).toContain('echo:a');
    // finish tool is always offered
    expect(llm.requests[0].tools?.map((t) => t.name)).toEqual(['echo', 'finish']);
  });

  test('reports unknown tools back to the model instead of crashing', async () => {
    const llm = new ScriptedLlm(
      (_req, turn) => [mock.tool('nope', {}), mock.tool('finish', { status: 'failed', summary: 'gave up' })][turn],
    );
    const r = await runAgent({ llm, system: 's', task: 't', tools: [echo], maxSteps: 5 });
    expect(r.status).toBe('failed');
    expect(r.trace[0]).toMatchObject({ tool: 'nope', isError: true });
  });

  test('nudges a model that replies in prose, and gives up at maxSteps', async () => {
    const llm = new ScriptedLlm(() => mock.text('I think I am done'));
    const r = await runAgent({ llm, system: 's', task: 't', tools: [echo], maxSteps: 3 });
    expect(r.status).toBe('incomplete');
    expect(llm.requests).toHaveLength(3);
    expect(JSON.stringify(llm.requests[1].messages)).toContain('Continue using tools');
  });

  test('tool exceptions become error results', async () => {
    const boom: AgentTool = {
      ...echo,
      name: 'boom',
      handler: async () => {
        throw new Error('kaput');
      },
    };
    const llm = new ScriptedLlm(
      (_req, turn) => [mock.tool('boom', {}), mock.tool('finish', { status: 'passed', summary: 'ok' })][turn],
    );
    const r = await runAgent({ llm, system: 's', task: 't', tools: [boom], maxSteps: 3 });
    expect(r.trace[0].output).toContain('kaput');
  });
});
