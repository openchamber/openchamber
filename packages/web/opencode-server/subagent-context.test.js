import { Effect } from 'effect';
import { expect, it } from 'vitest';
import { subagentBody } from './subagent-context.mjs';

const step = {
  type: 'assistant', model: { providerID: 'fixture', id: 'large' },
  tokens: { input: 50000, cache: { read: 50000, write: 0 }, output: 30000, reasoning: 12000 },
};
const compact = { type: 'compaction', status: 'completed' };
const line = 'Context: 142k/200k (71%) · 1 compaction';
const run = (history, { body = 'done', live = true, older = Effect.die('unexpected read') } = {}) => {
  const store = {
    get: id => Effect.succeed({ id }),
    messagesWithRefs: ({ type }) => type ? older : history,
  };
  const instances = { live: () => Effect.succeed(live), provide: () => effect => effect };
  const models = { get: (provider, id) => Effect.succeed(provider === 'fixture' && id === 'large' ? { limit: { context: 200000 } } : undefined) };
  return Effect.runPromise(subagentBody(Effect, { Service: { use: fn => fn(models) } }, { store, instances }, 'worker', body));
};

it('puts one reading before a long native result and keeps the body intact on replay', async () => {
  const history = Effect.succeed([{ type: 'idle' }, step, compact, { ...compact, status: 'failed' }]);
  const body = 'x'.repeat(18000);
  const result = await run(history, { body });
  expect(result).toBe(`${line}\n${body}`);
  expect(await run(history, { body: result })).toBe(result);
  expect(await run(history, { live: false })).toBe('Context: 142k · 1 compaction\ndone');
});

it('never claims a partial or failed count as zero', async () => {
  const history = Effect.succeed(Array(50).fill(step));
  expect(await run(history, { older: Effect.succeed([compact]) })).toBe(`${line}\ndone`);
  for (const older of [Effect.fail('down'), Effect.succeed(Array(50).fill(compact))]) {
    expect(await run(history, { older })).toBe('Context: 142k/200k (71%)\ndone');
  }
});

it('delivers the original text after compaction, absent usage, a failed read or a timeout', async () => {
  for (const history of [Effect.succeed([compact, step]), Effect.succeed([]), Effect.die('down'), Effect.never]) {
    expect(await run(history)).toBe('done');
  }
});
