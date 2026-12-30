import v8 from 'node:v8';
import { describe, expect, it } from 'vitest';

import { runWorkflowSandbox } from './sandbox.js';

const run = (body, {
  args,
  steps = {},
  snapshot = null,
  runId = 'wf_test0001',
  onAgent = async ({ prompt }) => `answer to ${prompt}`,
  onAsk = async () => ({ choice: null, note: 'yes' }),
  onReply = async ({ text }) => ({ url: `https://example.test/${text.length}` }),
} = {}) => {
  const phases = [];
  const logs = [];
  const calls = [];
  const asks = [];
  const replies = [];
  const recorded = [];
  const reused = [];
  const rejected = [];
  const sandbox = runWorkflowSandbox({
    body,
    args,
    runId,
    steps,
    snapshot,
    onAgent: (call) => {
      calls.push(call);
      return onAgent(call);
    },
    onAsk: (call) => {
      asks.push(call);
      return onAsk(call);
    },
    onReply: (call) => {
      replies.push(call);
      return onReply(call);
    },
    onStep: (step) => recorded.push(step),
    onStepReused: (key) => reused.push(key),
    onSnapshotRejected: (message) => rejected.push(message),
    onPhase: (title) => phases.push(title),
    onLog: (message) => logs.push(message),
  });
  const value = () => sandbox.result.then((end) => end.value);
  return { sandbox, value, phases, logs, calls, asks, replies, recorded, reused, rejected };
};

// An ask() that never gets an answer, and a promise that settles once the
// program reached it, so a test suspends a program that is waiting.
const unanswered = () => {
  let reached;
  const asked = new Promise((resolve) => { reached = resolve; });
  return { asked, onAsk: () => { reached(); return new Promise(() => {}); } };
};

describe('runWorkflowSandbox', () => {
  it('runs agents, phases and fan-out, and returns the script value', async () => {
    const { value, phases, calls } = run(`
      phase('Find')
      const first = await agent('list', { label: 'Lister' })
      phase('Audit')
      const audits = await pipeline(args.items, (item) => agent('audit ' + item))
      return { first, audits }
    `, { args: { items: ['a', 'b'] } });
    await expect(value()).resolves.toEqual({ first: 'answer to list', audits: ['answer to audit a', 'answer to audit b'] });
    expect(phases).toEqual(['Find', 'Audit']);
    expect(calls.map(({ prompt, phase }) => [prompt, phase])).toEqual([['list', 'Find'], ['audit a', 'Audit'], ['audit b', 'Audit']]);
    expect(calls[0].options).toEqual({ label: 'Lister' });
  });

  // Node 22 has Float16Array only behind a V8 flag. Turning the flag off puts a
  // newer Node in the same state.
  it('runs a script on a Node that has Float16Array only behind its flag', async () => {
    const own = Object.getOwnPropertyDescriptor(globalThis, 'Float16Array');
    delete globalThis.Float16Array;
    v8.setFlagsFromString('--no-js-float16array');
    try {
      await expect(run("return agent('list')").value()).resolves.toBe('answer to list');
    } finally {
      v8.setFlagsFromString('--js-float16array');
      if (own) Object.defineProperty(globalThis, 'Float16Array', own);
    }
  });

  it('counts identical calls, so each gets its own key in program order', async () => {
    const { value, calls } = run("return parallel([() => agent('same'), () => agent('same'), () => agent('other')])");
    await value();
    expect(calls.map(({ prompt, occurrence }) => [prompt, occurrence])).toEqual([['same', 1], ['same', 2], ['other', 1]]);
  });

  it('runs each pipeline item through its stages without waiting for the others', async () => {
    const order = [];
    const { value } = run(`
      return pipeline(['slow', 'fast'],
        (item) => agent('find ' + item),
        (found, item, index) => agent('check ' + found + ' #' + index),
      )
    `, {
      onAgent: async ({ prompt }) => {
        order.push(prompt);
        if (prompt === 'find slow') await new Promise((resolve) => setTimeout(resolve, 50));
        return prompt.replace('find ', '');
      },
    });
    await expect(value()).resolves.toEqual(['check slow #0', 'check fast #1']);
    expect(order.indexOf('check fast #1')).toBeLessThan(order.indexOf('check slow #0'));
  });

  it('ends a pipeline item at a stage that gives null, without starting the next stage', async () => {
    const { value, calls } = run(`
      return pipeline(['bad', 'good'], (item) => agent('find ' + item), (found) => agent('check ' + found))
    `, { onAgent: async ({ prompt }) => (prompt === 'find bad' ? null : prompt.replace('find ', '')) });
    await expect(value()).resolves.toEqual([null, 'check good']);
    expect(calls.map(({ prompt }) => prompt).sort()).toEqual(['check good', 'find bad', 'find good']);
  });

  it("files an agent under its own phase over the script's current one", async () => {
    const { value, calls } = run(`
      phase('Find')
      return parallel([() => agent('a'), () => agent('b', { phase: 'Verify' })])
    `);
    await value();
    expect(calls.map(({ prompt, phase }) => [prompt, phase])).toEqual([['a', 'Find'], ['b', 'Verify']]);
  });

  it('gives a run without args an empty object', async () => {
    const { value } = run(`return args.items ?? 'default'`);
    await expect(value()).resolves.toBe('default');
  });

  it('turns a failed agent and a failed task into null and logs the task', async () => {
    const { value, logs } = run(`
      return parallel([
        () => agent('fails'),
        () => { throw new Error('boom') },
        () => agent('works'),
      ])
    `, { onAgent: async ({ prompt }) => (prompt === 'fails' ? null : prompt) });
    await expect(value()).resolves.toEqual([null, null, 'works']);
    expect(logs).toEqual(['A task in parallel() failed: boom']);
  });

  it('ends the run when an agent call is refused, not just the call', async () => {
    // A rejected host operation means the call was invalid, not that the
    // agent failed: answering null would let the script treat a bug as an
    // outcome.
    const { sandbox } = run("return agent('work', { forkFrom: 'gone' })", { onAgent: async () => { throw new TypeError('forkFrom "gone" must name a successfully completed agent in this run'); } });
    await expect(sandbox.result).rejects.toThrow('forkFrom "gone"');
  });

  it.each([
    ['a function forkFrom', "return agent('work', { forkFrom: () => 'a' })", 'forkFrom must be'],
    ['a BigInt id', "return agent('work', { id: 1n })", 'id must be'],
    ['a valid forkFrom beside an unserializable option', "return agent('work', { forkFrom: 'a', schema: { const: 1n } })", 'must be JSON-serializable'],
    ['a bad name inside parallel()', "return parallel([() => agent('work', { id: 1n }), () => 'other'])", 'id must be'],
  ])('fails the run on %s before the call reaches the host', async (_case, body, message) => {
    // A JSON round trip would drop a function and stringify the options of a
    // BigInt, so the host would start a fresh agent with no name at all.
    const { sandbox, calls } = run(body);
    await expect(sandbox.result).rejects.toThrow(message);
    expect(calls).toEqual([]);
  });

  it('gives the script nothing of the host', async () => {
    const { value } = run("let loaded = 'refused'; try { require('node:fs'); loaded = 'loaded' } catch {} return [loaded, typeof process, typeof fetch, typeof setTimeout, typeof globalThis]");
    await expect(value()).resolves.toEqual(['refused', 'undefined', 'undefined', 'undefined', 'undefined']);
  });

  it.each(['Math.random()', 'Date.now()', 'crypto.randomUUID()'])('refuses %s outside a step, which would break a replay', async (expression) => {
    const { sandbox } = run(`return ${expression}`);
    await expect(sandbox.result).rejects.toThrow(/only available inside step\(\)/);
  });

  it('keeps dates built from a value', async () => {
    const { value } = run("return new Date('2026-01-02T00:00:00Z').getUTCFullYear()");
    await expect(value()).resolves.toBe(2026);
  });

  it('rejects with the script error', async () => {
    const { sandbox } = run("throw new Error('script broke')");
    await expect(sandbox.result).rejects.toThrow('script broke');
  });

  it('stops a script that never ends', async () => {
    const { sandbox } = run('while (true) {}');
    sandbox.terminate();
    await expect(sandbox.result).rejects.toMatchObject({ stopped: true });
  });

  it('runs a step once, journals its value and reads the clock inside it', async () => {
    const { value, recorded } = run(`
      const picked = step('pick', () => ({ at: Date.now() > 0, n: Math.random() < 2 }))
      return picked
    `);
    await expect(value()).resolves.toEqual({ at: true, n: true });
    expect(recorded).toEqual([expect.objectContaining({ name: 'pick', result: { at: true, n: true }, key: expect.stringMatching(/^step-[0-9a-f]+-1$/) })]);
  });

  it('returns a journaled step without running it again', async () => {
    const first = run("return step('pick', () => 41 + 1)");
    await first.value();
    const { key } = first.recorded[0];
    const second = run("return step('pick', () => { throw new Error('ran again') })", { steps: { [key]: 42 } });
    await expect(second.value()).resolves.toBe(42);
    expect(second.recorded).toEqual([]);
    expect(second.reused).toEqual([key]);
  });

  it.each([
    ["step('s', () => agent('x'))", 'agent() cannot run inside step()'],
    ["step('s', () => ask('x'))", 'ask() cannot run inside step()'],
    ["step('s', () => step('t', () => 1))", 'step() cannot run inside step()'],
    ["step('s', () => phase('P'))", 'phase() cannot run inside step()'],
    ["step('s', async () => 1)", 'takes a synchronous function'],
  ])('refuses %s', async (body, message) => {
    const { sandbox, recorded } = run(`return ${body}`);
    await expect(sandbox.result).rejects.toThrow(message);
    expect(recorded[0]).toMatchObject({ name: 's', error: expect.stringContaining(message) });
  });

  it('asks the host and resolves to the answer', async () => {
    const { value, asks } = run("return ask('Ship it?', { choices: ['Yes', 'No'] })", { onAsk: async () => ({ choice: 'Yes', note: '' }) });
    await expect(value()).resolves.toEqual({ choice: 'Yes', note: '' });
    expect(asks).toEqual([{ question: 'Ship it?', choices: ['Yes', 'No'], phase: null, occurrence: 1 }]);
  });

  it.each([
    ["ask('')", 'needs a question'],
    ["ask('q', { choices: [] })", 'choices is a list'],
    ["ask('q', { choices: ['a', 'a'] })", 'choices must differ'],
  ])('refuses %s', async (body, message) => {
    const { sandbox } = run(`return ${body}`);
    await expect(sandbox.result).rejects.toThrow(message);
  });

  it('replies through the host with the trimmed text and resolves to its url', async () => {
    const { value, replies } = run("phase('Answer'); return reply('  Looks good  ')");
    await expect(value()).resolves.toEqual({ url: 'https://example.test/10' });
    expect(replies).toEqual([{ text: 'Looks good', phase: 'Answer', occurrence: 1 }]);
  });

  it('rejects in the script when the host refuses the reply, so the script can go on', async () => {
    const { value } = run("try { await reply('hi') } catch (error) { return 'refused: ' + error.message }", {
      onReply: async () => ({ error: 'reply() works only in a run started by a GitHub or Linear webhook' }),
    });
    await expect(value()).resolves.toBe('refused: reply() works only in a run started by a GitHub or Linear webhook');
  });

  it.each([
    ["reply('   ')", 'needs a non-empty text'],
    ["reply('x'.repeat(60001))", 'at most 60000 characters'],
    ["step('s', () => reply('hi'))", 'cannot run inside step()'],
  ])('refuses %s', async (body, message) => {
    const { sandbox, replies } = run(`return ${body}`);
    await expect(sandbox.result).rejects.toThrow(message);
    expect(replies).toEqual([]);
  });

  it('does not reply again when a run resumes from its saved state', async () => {
    const waiting = unanswered();
    const first = run("const posted = await reply('Done'); const answer = await ask('More?'); return [posted.url, answer.note]", { onAsk: waiting.onAsk });
    await waiting.asked;
    await first.sandbox.suspend();
    const { state } = await first.sandbox.result;
    const second = run('throw new Error("the resumed run must not start over")', { snapshot: state, onAsk: async () => ({ choice: null, note: 'no' }) });
    await expect(second.value()).resolves.toEqual(['https://example.test/4', 'no']);
    expect(first.replies).toHaveLength(1);
    expect(second.replies).toEqual([]);
  });

  it('suspends where it waits on a question and resumes from the saved state', async () => {
    const waiting = unanswered();
    const first = run(`
      const n = step('n', () => 2)
      const reply = await ask('Go?')
      return [n, reply.note, await agent('after ' + reply.note)]
    `, { onAsk: waiting.onAsk });
    await waiting.asked;
    await expect(first.sandbox.suspend()).resolves.toBe(true);
    const end = await first.sandbox.result;
    expect(end.kind).toBe('suspended');

    const second = run('throw new Error("the resumed run must not start over")', { snapshot: end.state, onAsk: async () => ({ choice: null, note: 'go' }) });
    await expect(second.value()).resolves.toEqual([2, 'go', 'answer to after go']);
    expect(second.asks).toEqual([first.asks[0]]);
    expect(second.recorded).toEqual([]);
  });

  it('replays the script with the same calls when the saved state is from another build', async () => {
    const waiting = unanswered();
    const first = run("const reply = await ask('Go?'); return agent('after ' + reply.note)", { onAsk: waiting.onAsk });
    await waiting.asked;
    await first.sandbox.suspend();
    const { state } = await first.sandbox.result;
    const saved = JSON.parse(new TextDecoder().decode(state));
    saved.header.build = 'another-build';
    const second = run("const reply = await ask('Go?'); return agent('after ' + reply.note)", {
      snapshot: new TextEncoder().encode(JSON.stringify(saved)),
      onAsk: async () => ({ choice: null, note: 'go' }),
    });
    await expect(second.value()).resolves.toBe('answer to after go');
    expect(second.rejected).toEqual([expect.stringContaining('another psychoscript build')]);
    expect(second.asks).toEqual(first.asks);
  });
});
