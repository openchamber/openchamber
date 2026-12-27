export type TurnSnapshotDiff = {
    file?: string;
    status?: string;
    before?: string;
    after?: string;
    patch?: string;
    additions?: number;
    deletions?: number;
};

const sameTurnDiff = (shown: TurnSnapshotDiff, next: TurnSnapshotDiff): boolean => (
    shown.file === next.file
    && shown.status === next.status
    && shown.before === next.before
    && shown.after === next.after
    && shown.patch === next.patch
    && shown.additions === next.additions
    && shown.deletions === next.deletions
);

export const keepSameTurnDiffs = (shown: TurnSnapshotDiff[], next: TurnSnapshotDiff[]): TurnSnapshotDiff[] => {
    const shownByFile = new Map(shown.map((diff) => [diff.file, diff]));
    const kept = next.map((diff) => {
        const previous = shownByFile.get(diff.file);
        return previous && sameTurnDiff(previous, diff) ? previous : diff;
    });
    return kept.length === shown.length && kept.every((diff, index) => diff === shown[index]) ? shown : kept;
};

export const statusToGitCode = (status?: string): string => {
    if (status === 'added') return 'A';
    if (status === 'deleted') return 'D';
    return 'M';
};
