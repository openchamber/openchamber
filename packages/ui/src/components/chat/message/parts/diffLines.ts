const HUNK_RANGES = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

const namesOneFile = (oldHeader: string, newHeader: string): boolean => {
    const oldPath = oldHeader.slice(4).trim();
    const newPath = newHeader.slice(4).trim();
    if (oldPath === '/dev/null' || newPath === '/dev/null') return true;
    if (oldPath.startsWith('a/')) return newPath === `b/${oldPath.slice(2)}`;
    return oldPath.startsWith('/') && newPath === oldPath;
};

type DiffLine = { kind: 'file' | 'hunk' | 'added' | 'removed' | 'other'; line: string };

export const startsNextFile = (lines: readonly string[], index: number, oldRemaining: number, newRemaining: number): boolean => {
    if (!lines[index].startsWith('--- ') || !lines[index + 1]?.startsWith('+++ ')) return false;
    const following = lines[index + 2];
    const pairCompletesHunk = oldRemaining === 1 && newRemaining === 1 && !namesOneFile(lines[index], lines[index + 1]);
    if (following?.startsWith('@@')) return !pairCompletesHunk;
    return !following && oldRemaining <= 0 && newRemaining <= 0;
};

export function* readDiffLines(diffText: string): Generator<DiffLine> {
    const lines = diffText.split('\n');
    let inHunk = false;
    let oldRemaining = 0;
    let newRemaining = 0;

    for (const [index, line] of lines.entries()) {
        if (line.startsWith('@@')) {
            const ranges = HUNK_RANGES.exec(line);
            inHunk = true;
            oldRemaining = ranges ? Number(ranges[1] ?? 1) : 0;
            newRemaining = ranges ? Number(ranges[2] ?? 1) : 0;
            yield { kind: 'hunk', line };
            continue;
        }
        if (line.startsWith('diff --git ') || (inHunk && startsNextFile(lines, index, oldRemaining, newRemaining))) inHunk = false;

        if (line.startsWith('+')) {
            newRemaining--;
            yield { kind: inHunk || !line.startsWith('+++') ? 'added' : 'file', line };
        } else if (line.startsWith('-')) {
            oldRemaining--;
            yield { kind: inHunk || !line.startsWith('---') ? 'removed' : 'file', line };
        } else {
            if (!line.startsWith('\\')) {
                oldRemaining--;
                newRemaining--;
            }
            yield { kind: line.startsWith('diff --git ') ? 'file' : 'other', line };
        }
    }
}
