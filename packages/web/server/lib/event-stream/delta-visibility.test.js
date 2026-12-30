import { describe, expect, test } from 'bun:test';

import { commitStreamedText } from '../../../../ui/src/components/chat/lib/streamTextCommit.ts';
import { createDeltaVisibility } from './delta-visibility.js';

const event = (type, data) => ({ type, data: { sessionID: 'ses_1', assistantMessageID: 'msg_1', ...data } });
const textStream = (ordinal = 0) => {
  const visibility = createDeltaVisibility();
  visibility(event('session.text.started', { ordinal }));
  return (delta) => visibility(event('session.text.delta', { ordinal, delta }));
};

const random = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const WORDS = ['alpha', 'beta', 'gamma', '**bold**', '`code`', 'done.', 'why?', '1.', '-', '#', '__x__', 'a'.repeat(40)];
const LINES = [
  (words) => words(8), (words) => words(30), (words) => words(90), () => '', () => '', () => '   ', (words) => `- ${words(5)}`,
  (words) => `  * ${words(3)}`, (words) => `12. ${words(4)}`, (words) => `## ${words(3)}`, () => '**Title**', () => '__Title__:', () => '```ts', () => '```', () => '~~~~', () => '~~~~',
  () => '    ```', () => '```` ', () => 'x'.repeat(700), () => '|a|b|', () => '-', () => '1.', () => '#',
];

const documentOf = (next) => {
  const words = (count) => Array.from({ length: 1 + Math.floor(next() * count) }, () => WORDS[Math.floor(next() * WORDS.length)]).join(' ');
  return Array.from({ length: 5 + Math.floor(next() * 60) }, () => LINES[Math.floor(next() * LINES.length)](words)).join('\n');
};

describe('delta visibility', () => {
  test('never holds a delta that lets the chat show more text', () => {
    let deltas = 0;
    let shownSteps = 0;
    for (let seed = 1; seed <= 1500; seed += 1) {
      const next = random(seed);
      const text = documentOf(next);
      const largest = [3, 12, 60, 400][seed % 4];
      const read = textStream();
      let sent = 0;
      let shown = 0;
      while (sent < text.length) {
        const delta = text.slice(sent, sent + 1 + Math.floor(next() * largest));
        sent += delta.length;
        const visibility = read(delta);
        const nowShown = commitStreamedText(text.slice(0, sent)).length;
        deltas += 1;
        if (nowShown > shown) {
          shownSteps += 1;
          if (visibility !== 'now') throw new Error(`seed ${seed}: held ${JSON.stringify(delta)} at ${sent}, though the chat went from ${shown} to ${nowShown} characters`);
        }
        shown = nowShown;
      }
    }
    expect(shownSteps).toBeGreaterThan(10_000);
    expect(deltas).toBeGreaterThan(shownSteps);
  }, 60_000);

  test('holds the words of a paragraph and lets its end through', () => {
    const read = textStream();
    expect(['A para', 'graph that', ' goes on.'].map(read)).toEqual(['held', 'held', 'held']);
    expect(read('\n')).toBe('held');
    expect(read('\n')).toBe('now');
    expect(read('Next')).toBe('held');
  });

  test('holds the lines of a short code block until it closes', () => {
    const read = textStream();
    expect(['```ts\n', 'const a = 1;\n', 'const b = 2;\n'].map(read)).toEqual(['held', 'held', 'held']);
    expect(read('```\n')).toBe('now');
  });

  test('sends a tool call\'s file name at once and holds the rest of its input', () => {
    const visibility = createDeltaVisibility();
    visibility(event('session.tool.input.started', { id: 'call_1' }));
    const read = (delta) => visibility(event('session.tool.input.delta', { id: 'call_1', delta }));
    expect(['{"file', 'Path":"/repo/a', '.ts"', ',"content":"const x', ' = \\"y\\""}'].map(read)).toEqual(['held', 'held', 'now', 'held', 'held']);
  });

  test('sends a part it did not see begin, and everything that is not a delta, at once', () => {
    const visibility = createDeltaVisibility();
    expect(visibility(event('session.text.delta', { ordinal: 0, delta: 'middle' }))).toBe('now');
    expect(visibility({ type: 'session.updated', data: {} })).toBe('now');
    expect(visibility(null)).toBe('now');
    expect(visibility(event('session.reasoning.delta', { ordinal: 0, delta: 'hm' }))).toBe('reasoning');
  });
});
