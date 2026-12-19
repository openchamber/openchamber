import { describe, expect, it } from 'vitest';
import { publicationTarget } from './publication.js';

const idle = { id: 'end', type: 'idle', outcome: 'succeeded' };
const answer = { type: 'assistant', id: 'answer', time: { completed: 42 }, finish: 'stop', content: [{ type: 'text', text: 'Ready' }] };
const tool = { type: 'assistant', id: 'request', finish: 'tool-calls' };

describe('lead publication', () => {
  it('replays only the requested answer even after a later human turn', () => {
    const history = [idle, { ...answer, id: 'later' }, { type: 'user' }, idle, answer, tool];
    expect(publicationTarget(history, tool.id)).toBe(answer.id);
    expect(publicationTarget(history, 'another-session')).toBeNull();
    expect(publicationTarget([answer, tool], tool.id)).toBeUndefined();
  });

  it('discards interruptions, steering, tool continuations and empty replies', () => {
    for (const history of [
      [{ ...idle, outcome: 'interrupted' }, answer, tool],
      [idle, answer, { type: 'user' }, tool],
      [idle, answer, { type: 'synthetic' }, tool],
      [idle, answer, { ...tool, id: 'more' }, tool],
      [idle, { ...answer, content: [{ type: 'reasoning', text: 'private' }] }, tool],
      [idle, answer, idle, tool],
    ]) expect(publicationTarget(history, tool.id)).toBeNull();
  });
});
