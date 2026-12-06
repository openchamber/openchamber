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

  const runLines = async (text, size, maxCaptured) => {
    let warned = 0;
    const out = [];
    await pipeline(Readable.from(splitEvery(text, size)), createLineRewriter([['directory']], (value) => `/nodes/n${value}`, () => { warned += 1; }, maxCaptured), async function* collect(source) {
      for await (const chunk of source) out.push(String(chunk));
    });
    return { lines: out.join('').split('\n').filter(Boolean), warned };
  };

  it('rewrites the directory of each line as it streams, and answers a line it cannot finish with an error for its directory', async () => {
    const big = 'é'.repeat(20_000);
    const text = [
      JSON.stringify({ directory: '/a', status: { files: [{ path: 'x' }], note: big } }),
      '{"directory": "/broken", "status": "unterminated',
      JSON.stringify({ directory: '/b "q"', error: 'e' }),
      'also not json',
      JSON.stringify({ directory: '/c' }),
    ].join('\n');
    for (const size of [3, 1000, 1_000_000]) {
      const { lines, warned } = await runLines(text, size);
      const parsed = lines.map((line) => { try { return JSON.parse(line); } catch { return line; } });
      expect(parsed[0]).toEqual({ directory: '/nodes/n/a', status: { files: [{ path: 'x' }], note: big } });
      expect(typeof parsed[1]).toBe('string');
      expect(parsed[2]).toEqual({ directory: '/nodes/n/broken', error: expect.any(String), code: 'node_answer_unreadable' });
      expect(parsed[3]).toEqual({ directory: '/nodes/n/b "q"', error: 'e' });
      expect(parsed[4]).toBe('also not json');
      expect(parsed[5]).toEqual({ directory: '/nodes/n/c' });
      expect(warned).toBe(1);
    }
  });

  it('leaves values that are not strings, and keys named like a path elsewhere', async () => {
    const answer = { projects: [{ directory: '/p', root: null, worktrees: [{ path: '/w', head: 'h' }], status: { path: '/keep' } }] };
    const out = JSON.parse(await run([['projects', '*', 'directory'], ['projects', '*', 'root'], ['projects', '*', 'worktrees', '*', 'path']], [JSON.stringify(answer)]));
    expect(out).toEqual({ projects: [{ directory: '/nodes/n/p', root: null, worktrees: [{ path: '/nodes/n/w', head: 'h' }], status: { path: '/keep' } }] });
  });

  it('rewrites a line of any length, holding only the directory it rewrites, and leaves a directory over the cap as it is', async () => {
    const long = JSON.stringify({ directory: '/a', pad: 'y'.repeat(300_000) });
    const tooLong = JSON.stringify({ directory: `/${'d'.repeat(200)}`, pad: 'z' });
    for (const size of [7, 4096, 1_000_000]) {
      const { lines, warned } = await runLines(`${long}\n${tooLong}\n`, size, 100);
      expect(JSON.parse(lines[0]).directory).toBe('/nodes/n/a');
      expect(JSON.parse(lines[0]).pad).toHaveLength(300_000);
      expect(lines[1]).toBe(tooLong);
      expect(warned).toBe(1);
      expect(lines).toHaveLength(2);
    }
  });

  it('answers a line whose brackets balance but whose grammar is broken with an error for its directory', async () => {
    const broken = [
      '{"directory": "/x", "status": }',
      '{"directory": "/y" "status": 1}',
      '{"directory": "/z", "n": 01}',
      '{"directory": "/w"} trailing',
      '{"directory": "/v", "list": [1,]}',
    ];
    const valid = JSON.stringify({ directory: '/ok', n: -1.5e3, t: true, f: false, z: null, list: [1, 'two', { a: [] }] });
    const { lines, warned } = await runLines(`${broken.join('\n')}\n${valid}\n`, 4);
    const errors = lines.map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter((entry) => entry?.code === 'node_answer_unreadable');
    expect(errors.map((entry) => entry.directory)).toEqual(['/nodes/n/x', '/nodes/n/y', '/nodes/n/z', '/nodes/n/w', '/nodes/n/v']);
    expect(JSON.parse(lines.at(-1))).toEqual({ ...JSON.parse(valid), directory: '/nodes/n/ok' });
    expect(warned).toBe(1);
  });

  it('answers a line with an invalid escape or a raw control character in any string with its directory\'s error line', async () => {
    const broken = [
      '{"directory": "/a", "x": "bad \\q escape"}',
      '{"directory": "/b", "x": "\\u12G4"}',
      `{"directory": "/c", "x": "tab\there"}`,
      '{"directory": "/d", "x": "unterminated \\u12"}',
    ];
    const valid = JSON.stringify({ directory: '/ok', x: 'quote " slash / back \\ \u00e9 \n' });
    for (const size of [1, 5, 1000]) {
      const { lines, warned } = await runLines(`${broken.join('\n')}\n${valid}\n`, size);
      const errors = lines.map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter((entry) => entry?.code === 'node_answer_unreadable');
      expect(errors.map((entry) => entry.directory)).toEqual(['/nodes/n/a', '/nodes/n/b', '/nodes/n/c', '/nodes/n/d']);
      expect(JSON.parse(lines.at(-1))).toEqual({ ...JSON.parse(valid), directory: '/nodes/n/ok' });
      expect(warned).toBe(1);
    }
  });
});
