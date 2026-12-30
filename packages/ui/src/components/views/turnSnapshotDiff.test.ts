import { expect, test } from 'bun:test';
import { diffDataOfTurn } from './diffView/diffData';
import { keepSameTurnDiffs } from './turnSnapshotDiff';

const patchOf = (file: string, text: string) => `--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-old\n+${text}\n`;
const entry = (file: string, text: string) => ({ file, patch: patchOf(file, text), status: 'modified', additions: 1, deletions: 1 });

test('an agent edit to one file leaves the parsed diff of the others alone', () => {
    const shown = [entry('a.ts', 'one'), entry('b.ts', 'one')];
    const [a, b] = shown.map((diff) => diffDataOfTurn(diff.file, diff));
    const next = keepSameTurnDiffs(shown, [entry('a.ts', 'one'), entry('b.ts', 'two'), entry('c.ts', 'new')]);
    expect(diffDataOfTurn('a.ts', next[0])).toBe(a);
    expect(diffDataOfTurn('b.ts', next[1])).not.toBe(b);
    expect(next.map((diff) => diff.file)).toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(keepSameTurnDiffs(shown, [entry('a.ts', 'one'), entry('b.ts', 'one')])).toBe(shown);
    expect(keepSameTurnDiffs(shown, [entry('b.ts', 'one')])).toHaveLength(1);
});
