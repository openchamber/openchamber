import { describe, expect, it } from 'vitest';
import { loadRoutingHistory } from './history.js';

const user = (id, text) => ({ id, type: 'user', text });
const assistant = (id, text, extra = {}) => ({
  id,
  type: 'assistant',
  content: [{ type: 'text', text }],
  finish: 'stop',
  time: { completed: 2 },
  model: { providerID: 'provider', id: 'model' },
  ...extra,
});

// v2 message records are flat and a page lists them newest first.
const page = (data) => ({ data: [...data].reverse(), cursor: {} });

describe('routing history', () => {
  it('carries the thinking variant of the last answer into the cache hold input', async () => {
    const records = [user('u1', 'request'), assistant('a1', 'answer', { model: { providerID: 'provider', id: 'model', variant: 'xhigh' } })];
    const { history, lastAnswer } = await loadRoutingHistory({
      readPage: async () => page(records),
      signal: new AbortController().signal,
    });
    expect(history).toEqual([{ role: 'user', text: 'request' }, { role: 'assistant', text: 'answer' }]);
    expect(lastAnswer).toEqual({ providerID: 'provider', modelID: 'model', completed: 2, variant: 'xhigh' });
  });

  it('omits the variant when the last answer has none', async () => {
    const { lastAnswer } = await loadRoutingHistory({
      readPage: async () => page([user('u1', 'request'), assistant('a1', 'answer')]),
      signal: new AbortController().signal,
    });
    expect(lastAnswer).toEqual({ providerID: 'provider', modelID: 'model', completed: 2 });
  });
});
