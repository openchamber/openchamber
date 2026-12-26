import { describe, expect, it } from 'vitest';

import { checkScriptAutomation, wrapScript } from './script-wait.js';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

// Code Mode runs the program as an async body with `state` among its globals.
const run = (code, state = null) => new AsyncFunction('state', wrapScript(code))(state);

describe('wrapScript', () => {
  it('wakes on a non-empty string or { wake }, and keeps the script\'s state between runs', async () => {
    expect(await run('return "deployed"')).toEqual({ done: true, state: { s: null, wake: 'deployed' } });
    expect(await run('return { wake: "  red to green  ", state: 3 }')).toEqual({ done: true, state: { s: 3, wake: 'red to green' } });
    expect(await run('return { state: (state ?? 0) + 1 }', { s: 1 })).toEqual({ state: { s: 2 } });
    expect(await run('if (state === "seen") return; return { state: "seen" }', { s: 'seen' })).toEqual({ state: { s: 'seen' } });
    expect(await run('return "   "', { s: 7 })).toEqual({ state: { s: 7 } });
  });

  it('keeps waiting for nothing, a blank string and any object with state, even beside other keys', async () => {
    expect(await run('return null', { s: 1 })).toEqual({ state: { s: 1 } });
    expect(await run('return undefined', { s: 1 })).toEqual({ state: { s: 1 } });
    expect(await run('return ""', { s: 1 })).toEqual({ state: { s: 1 } });
    expect(await run('return { state: 2, done: true }')).toEqual({ state: { s: 2 } });
    expect(await run('return { state: 2, wake: 123 }')).toEqual({ state: { s: 2 } });
    expect(await run('return { state: 2, wake: "   " }')).toEqual({ state: { s: 2 } });
    expect(await run('return { state: null }', { s: 1 })).toEqual({ state: { s: null } });
  });

  it('ends on a return shape it does not accept, naming the accepted shapes and the value it got', async () => {
    const error = (shown) => `A script wait must return nothing, { state }, a non-empty string, or { wake: "reason" }; got ${shown}.`;
    const cases = [
      ['return { done: true }', '{"done":true}'],
      ['return true', 'true'],
      ['return false', 'false'],
      ['return 0', '0'],
      ['return 42', '42'],
      ['return []', '[]'],
      ['return [1, 2]', '[1,2]'],
      ['return {}', '{}'],
      ['return { wake: 123 }', '{"wake":123}'],
      ['return { wake: "" }', '{"wake":""}'],
      ['return { wake: "   " }', '{"wake":"   "}'],
      ['return { wakeup: "ready" }', '{"wakeup":"ready"}'],
      ['return 10n', '10'],
      ['const loop = {}; loop.self = loop; return loop', '[object Object]'],
    ];
    for (const [code, shown] of cases) {
      expect(await run(code, { s: 'kept' })).toEqual({ done: true, state: { s: 'kept', error: error(shown) } });
    }
  });

  it('ends on a throw and keeps its error, so a failure OpenCode retries is not missed', async () => {
    expect(await run('throw new Error("boom")', { s: 4 })).toMatchObject({ done: true, state: { s: 4, error: expect.stringContaining('boom') } });
    expect(await run('throw ""')).toMatchObject({ done: true, state: { error: 'it threw an empty value' } });
  });
});

describe('checkScriptAutomation', () => {
  const answering = (record) => async () => record;

  it('reads a wake, a failed run, an ended automation and one still running', async () => {
    expect(await checkScriptAutomation(answering({ status: 'done', state: { wake: 'deployed' } }), 'aut_1')).toEqual({ kind: 'fired', summary: 'deployed' });
    expect(await checkScriptAutomation(answering({ status: 'active', lastOutcome: 'failed', lastOutput: 'Error: boom' }), 'aut_1'))
      .toEqual({ kind: 'ended', reason: 'the script failed: Error: boom' });
    expect(await checkScriptAutomation(answering({ status: 'done', lastOutcome: 'expired' }), 'aut_1')).toMatchObject({ kind: 'ended', reason: expect.stringContaining('time ran out') });
    expect(await checkScriptAutomation(answering({ status: 'active', lastOutcome: 'fired' }), 'aut_1')).toEqual({ kind: 'waiting' });
    expect(await checkScriptAutomation(answering({ status: 'done', state: { error: '' } }), 'aut_1')).toEqual({ kind: 'ended', reason: 'the script failed: it gave no error text' });
    expect(await checkScriptAutomation(async () => { throw Object.assign(new Error('gone'), { status: 404 }); }, 'aut_1'))
      .toMatchObject({ kind: 'ended', reason: expect.stringContaining('deleted') });
  });

  it('ends the wait with the wrapper\'s error when the script returns a shape it does not accept', async () => {
    const result = await run('return { done: true }', { s: 'kept' });
    expect(await checkScriptAutomation(answering({ status: 'done', lastOutcome: 'fired', state: result.state }), 'aut_1')).toEqual({
      kind: 'ended',
      reason: 'the script failed: A script wait must return nothing, { state }, a non-empty string, or { wake: "reason" }; got {"done":true}.',
    });
  });

  it('carries the run history on a waiting answer, and drops what it cannot read', async () => {
    expect(await checkScriptAutomation(answering({ status: 'active', runCount: 12, lastRunAt: 1_700_000_000_000 }), 'aut_1'))
      .toEqual({ kind: 'waiting', runCount: 12, lastRunAt: 1_700_000_000_000 });
    expect(await checkScriptAutomation(answering({ status: 'active', runCount: 0 }), 'aut_1'))
      .toEqual({ kind: 'waiting', runCount: 0 });
    expect(await checkScriptAutomation(answering({ status: 'active', runCount: 'many', lastRunAt: 'yesterday' }), 'aut_1'))
      .toEqual({ kind: 'waiting' });
    expect(await checkScriptAutomation(answering({ status: 'active' }), 'aut_1')).toEqual({ kind: 'waiting' });
  });
});
