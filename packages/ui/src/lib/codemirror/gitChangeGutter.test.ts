import { describe, expect, test } from 'bun:test';
import { computeGitHunks, computeGitLineChanges } from './gitChangeGutter';

const lines = (...values: string[]) => `${values.join('\n')}\n`;

describe('computeGitLineChanges', () => {
  test('an unchanged file has no markers', () => {
    const text = lines('a', 'b', 'c');
    expect([...computeGitLineChanges(text, text)]).toEqual([]);
  });

  test('marks inserted, rewritten and trailing lines by their line in the current file', () => {
    const baseline = lines('l1', 'l2', 'l3', 'l4', 'l5', 'l6');
    const current = lines('l1', 'NEW', 'l2', 'l3x', 'l5', 'l6', 'end');

    expect([...computeGitLineChanges(baseline, current)]).toEqual([
      [2, 'added'],
      [4, 'modified'],
      [7, 'added'],
    ]);
  });

  test('marks a removal on the line above the gap, or line 1 when the top was removed', () => {
    expect([...computeGitLineChanges(lines('a', 'b', 'c'), lines('a', 'c'))]).toEqual([[1, 'deleted']]);
    expect([...computeGitLineChanges(lines('a', 'b', 'c'), lines('b', 'c'))]).toEqual([[1, 'deletedAbove']]);
  });

  test('an emptied file marks the removal above line 1', () => {
    expect([...computeGitLineChanges(lines('a', 'b'), '')]).toEqual([[1, 'deletedAbove']]);
  });

  test('a new file is all added', () => {
    expect([...computeGitLineChanges('', lines('x', 'y'))]).toEqual([[1, 'added'], [2, 'added']]);
  });
});

describe('computeGitHunks', () => {
  // Reverting every hunk, last first so earlier offsets stay valid, must
  // give back the baseline exactly: that is what the Revert button relies on.
  const revertAll = (baseline: string, current: string) => computeGitHunks(baseline, current)
    .reverse()
    .reduce((text, hunk) => text.slice(0, hunk.from) + hunk.original + text.slice(hunk.to), current);

  test('each hunk covers its range of the current file and carries the baseline lines', () => {
    const baseline = lines('one', 'two', 'three', 'four', 'five');
    const current = lines('one', 'TWO', 'three', 'five', 'six');
    expect(computeGitHunks(baseline, current)).toEqual([
      { kind: 'modified', from: 4, to: 8, original: 'two\n' },
      { kind: 'deleted', from: 14, to: 14, original: 'four\n' },
      { kind: 'added', from: 19, to: 23, original: '' },
    ]);
  });

  test('reverting every hunk restores the baseline', () => {
    const cases: Array<[string, string]> = [
      [lines('a', 'b', 'c'), lines('a', 'c')],
      [lines('a', 'b', 'c'), lines('b', 'c')],
      [lines('a', 'b'), ''],
      ['', lines('x', 'y')],
      ['x\ny', 'x\nz'],
      [lines('l1', 'l2', 'l3', 'l4', 'l5', 'l6'), lines('l1', 'NEW', 'l2', 'l3x', 'l5', 'l6', 'end')],
    ];
    for (const [baseline, current] of cases) expect(revertAll(baseline, current)).toBe(baseline);
  });

  const randomFrom = (seed: number) => (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * limit);
  };

  test('reverting every hunk restores the baseline for any two texts', () => {
    const random = randomFrom(11);
    const text = (length: number, kinds: number) => (
      Array.from({ length: random(length) }, () => `l${random(kinds)}`).join('\n') + (random(2) ? '\n' : '')
    );
    for (let index = 0; index < 400; index += 1) {
      const baseline = text(12, 6);
      const current = text(12, 6);
      expect(revertAll(baseline, current)).toBe(baseline);
    }
    for (const kinds of [3, 60, 5_000, 1_000_000]) {
      const baseline = text(4_000, kinds);
      const current = text(4_000, kinds);
      expect(revertAll(baseline, current)).toBe(baseline);
    }
  });

  test('scattered edits keep one hunk each when there are more of them than the exact diff takes', () => {
    const baseline = Array.from({ length: 20_000 }, (_, index) => (index % 5 === 4 ? '}' : `line ${index}`));
    const current = baseline.map((line, index) => (index % 25 === 3 ? `${line} changed` : line));
    const hunks = computeGitHunks(lines(...baseline), lines(...current));
    expect(hunks).toHaveLength(800);
    expect(hunks[1]).toMatchObject({ kind: 'modified', original: 'line 28\n' });
    expect(revertAll(lines(...baseline), lines(...current))).toBe(lines(...baseline));
  });

  // The exact diff takes minutes on these, so losing the bound fails the test by its timeout.
  test('a rewrite at the size limit does not freeze the editor', () => {
    const text = (key: string, step: number) => lines(...Array.from({ length: 45_000 }, (_, index) => `${key} ${(index * step) % 45_000} text`));
    const rewritten: Array<[string, string]> = [
      [text('old', 1), text('new', 1)],
      [text('same', 1), text('same', 7_919)],
    ];
    for (const [baseline, current] of rewritten) expect(revertAll(baseline, current)).toBe(baseline);
  }, 60_000);
});
