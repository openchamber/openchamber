import { expect, test } from 'bun:test';
import { layoutCommitGraph } from './commitGraph';

test('a merged track continues past intervening commits to its base and ends before its column is reused', () => {
  const commits = [
    { hash: 'merge', parents: ['main', 'topic'] },
    { hash: 'topic', parents: ['base'] },
    { hash: 'main', parents: ['base'] },
    { hash: 'base', parents: ['older'] },
    { hash: 'other', parents: [] },
  ];
  const { rows } = layoutCommitGraph(commits);
  const [merge, topic, main, base, other] = rows;
  expect(layoutCommitGraph(commits.slice(0, 3)).rows).toEqual(rows.slice(0, 3));
  expect(merge?.segments.find(s => s.track === topic?.track)).toEqual({ from: 0, to: 1, half: 'bottom', track: topic?.track });
  expect(main?.segments.find(s => s.track === topic?.track)).toEqual({ from: 1, to: 1, half: 'full', track: topic?.track });
  expect(base?.segments.find(s => s.track === topic?.track)).toEqual({ from: 1, to: 0, half: 'top', track: topic?.track });
  expect(other?.column).toBe(topic?.column);
  expect(other?.track).not.toBe(topic?.track);
  expect(other?.segments).toEqual([{ from: 0, to: 0, half: 'full', track: merge?.track }]);
});

test('ten parallel tips keep distinct tracks in a 110px gutter and converge on their shared parent', () => {
  const tips = Array.from({ length: 10 }, (_, i) => ({ hash: String(i), parents: ['root'] }));
  const graph = layoutCommitGraph([...tips, { hash: 'root', parents: [] }]);
  expect(graph.width).toBe(110);
  expect(graph.spacing).toBe(10);
  expect(new Set(graph.rows.slice(0, 10).map(row => row.column)).size).toBe(10);
  expect(graph.rows.at(-1)?.segments.map(segment => segment.to)).toEqual(Array(10).fill(0));
});
