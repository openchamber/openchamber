import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { describe, expect, it } from 'vitest';

import { createAnswerRewriter, createLineRewriter } from './answer-rewriter.js';

const run = async (paths, chunks) => {
  const out = [];
  await pipeline(Readable.from(chunks.map((chunk) => Buffer.from(chunk))), createAnswerRewriter(paths, (value) => `/nodes/n${value}`), async function* collect(source) {
    for await (const chunk of source) out.push(String(chunk));
  });
  return out.join('');
};

const splitEvery = (text, size) => {
  const bytes = Buffer.from(text);
  const chunks = [];
  for (let at = 0; at < bytes.length; at += size) chunks.push(bytes.subarray(at, at + size));
  return chunks;
};

describe('createAnswerRewriter', () => {
  it('rewrites only the declared paths, however the answer is cut into chunks', async () => {
    const answer = {
      revision: 3,
      session: { sessionId: 's', directory: '/repo', items: [{ text: 'see "/repo" \\ here', directory: '/not-me' }] },
      sessions: [{ directory: '/a' }, { directory: '/b', note: 'é✓' }],
      directory: '/root-level-stays',
    };
    const paths = [['session', 'directory'], ['sessions', '*', 'directory']];
    for (const size of [1, 2, 3, 7, 1000]) {
      const rewritten = JSON.parse(await run(paths, splitEvery(JSON.stringify(answer), size)));
      expect(rewritten).toEqual({
        ...answer,
        session: { ...answer.session, directory: '/nodes/n/repo' },
        sessions: [{ directory: '/nodes/n/a' }, { directory: '/nodes/n/b', note: 'é✓' }],
      });
    }
  });

  it('rewrites each line of a line-delimited answer on its own, and passes a malformed line unchanged once warned', async () => {
    const lines = [
      JSON.stringify({ directory: '/a', status: { files: [{ path: 'x' }] } }),
      '{"directory": "/broken", "status": "unterminated',
      JSON.stringify({ directory: '/b "q"', error: 'e' }),
      'also not json',
      JSON.stringify({ directory: '/c' }),
    ].join('\n') + '\n';
    for (const size of [3, 1000]) {
      let warned = 0;
      const out = [];
      await pipeline(Readable.from(splitEvery(lines, size)), createLineRewriter([['directory']], (value) => `/nodes/n${value}`, () => { warned += 1; }), async function* collect(source) {
        for await (const chunk of source) out.push(String(chunk));
      });
      const result = out.join('').split('\n');
      expect(JSON.parse(result[0])).toEqual({ directory: '/nodes/n/a', status: { files: [{ path: 'x' }] } });
      expect(result[1]).toBe('{"directory": "/broken", "status": "unterminated');
      expect(JSON.parse(result[2])).toEqual({ directory: '/nodes/n/b "q"', error: 'e' });
      expect(result[3]).toBe('also not json');
      expect(JSON.parse(result[4])).toEqual({ directory: '/nodes/n/c' });
      expect(warned).toBe(1);
    }
  });

  it('leaves values that are not strings, and keys named like a path elsewhere', async () => {
    const answer = { projects: [{ directory: '/p', root: null, worktrees: [{ path: '/w', head: 'h' }], status: { path: '/keep' } }] };
    const out = JSON.parse(await run([['projects', '*', 'directory'], ['projects', '*', 'root'], ['projects', '*', 'worktrees', '*', 'path']], [JSON.stringify(answer)]));
    expect(out).toEqual({ projects: [{ directory: '/nodes/n/p', root: null, worktrees: [{ path: '/nodes/n/w', head: 'h' }], status: { path: '/keep' } }] });
  });

  it('treats a long line the same however it is cut: rewritten up to the cap, passed whole beyond it', async () => {
    const short = JSON.stringify({ directory: '/a', pad: 'x'.repeat(40) });
    const long = JSON.stringify({ directory: '/b', pad: 'y'.repeat(200) });
    const text = `${short}\n${long}\n`;
    for (const size of [5, 64, 120, text.length]) {
      const out = [];
      let warned = 0;
      await pipeline(Readable.from(splitEvery(text, size)), createLineRewriter([['directory']], (value) => `/nodes/n${value}`, () => { warned += 1; }, 100), async function* collect(source) {
        for await (const chunk of source) out.push(String(chunk));
      });
      const [first, second] = out.join('').split('\n');
      expect(JSON.parse(first).directory).toBe('/nodes/n/a');
      expect(second).toBe(long);
      expect(warned).toBe(1);
    }
  });
});
