import React from 'react';
import type { SelectedLineRange } from '@pierre/diffs';
import { useStore } from 'zustand';
import { shallow } from 'zustand/shallow';
import { createStore } from 'zustand/vanilla';

import {
    createUnfinishedCommentStore, fileCommentKey, hasUnfinishedText, trackUnfinishedComments,
    type CommentFields, type FileCommentPlace,
} from '@/lib/unfinishedComments';
import { hasLines } from '@/lib/commentAnchor';
import { diffLineSource } from '@/lib/diff/selectedDiffLines';
import { diffCommentOriginKey } from '@/lib/diffCommentOrigin';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGitStore } from '@/stores/useGitStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { isEmptyDiff } from './changedFiles';
import type { DiffData, FileEntry } from './types';

export const WORKING_SCOPE = diffCommentOriginKey({ kind: 'working-tree' });
export const STAGED_SCOPE = diffCommentOriginKey({ kind: 'working-tree', staged: true });
const WORKING_SCOPES: ReadonlySet<string> = new Set([WORKING_SCOPE, STAGED_SCOPE]);

type DiffPlace = { directory: string; path: string; scope: string };

export type KeptDiff = DiffPlace & {
    runtimeKey: string;
    branch: string | null;
    sessionId: string | null;
    file: FileEntry;
    diff: DiffData;
};

export const diffCommentStore = createUnfinishedCommentStore<SelectedLineRange>();
trackUnfinishedComments(diffCommentStore);

const keptDiffStore = createStore<{ kept: readonly KeptDiff[] }>(() => ({ kept: [] }));

const commentPlace = (runtimeKey: string, { directory, path, scope }: DiffPlace, kind: FileCommentPlace['kind']): FileCommentPlace => (
    { runtimeKey, path: `${directory}/${path}`, kind, scope }
);

const commentsAt = (fields: Readonly<Record<string, CommentFields<SelectedLineRange>>>, runtimeKey: string, place: DiffPlace) => [
    fields[fileCommentKey(commentPlace(runtimeKey, place, 'line'))],
    fields[fileCommentKey(commentPlace(runtimeKey, place, 'whole-file'))],
];

const holdsComment = (...at: Parameters<typeof commentsAt>): boolean => commentsAt(...at).some(hasUnfinishedText);

const sessionHoldsComment = (sessionId: string | null, ...at: Parameters<typeof commentsAt>): boolean => commentsAt(...at).some((comments) => (
    comments !== undefined
    && (Boolean(comments.fresh?.text) || Object.values(comments.edits).some(({ editing }) => editing?.sessionId === sessionId))
));

diffCommentStore.subscribe(({ fields }) => {
    keptDiffStore.setState((state) => {
        const kept = state.kept.filter((entry) => sessionHoldsComment(entry.sessionId, fields, entry.runtimeKey, entry));
        return kept.length === state.kept.length ? state : { kept };
    });
});

const isSameRecord = (first: KeptDiff, second: KeptDiff): boolean => (
    first.runtimeKey === second.runtimeKey && first.directory === second.directory && first.path === second.path && first.scope === second.scope
    && first.branch === second.branch && first.sessionId === second.sessionId
);

const keepDiff = (next: KeptDiff): void => {
    keptDiffStore.setState((state) => {
        const known = state.kept.find((entry) => isSameRecord(entry, next));
        if (known && shallow({ ...known, file: null }, { ...next, file: null }) && shallow(known.file, next.file)) return state;
        return { kept: [...state.kept.filter((entry) => entry !== known), next] };
    });
};

export const leavesCommentOut = (place: DiffPlace | null, { fileDiff }: DiffData): boolean => {
    if (!place || !fileDiff?.isPartial || fileDiff.hunks.length === 0) return false;
    const fields = diffCommentStore.getState().fields[fileCommentKey(commentPlace(getRuntimeKey(), place, 'line'))];
    const comments = fields ? [...(fields.fresh?.text ? [fields.fresh] : []), ...Object.values(fields.edits)] : [];
    return comments.some(({ selection, anchor }) => (
        selection !== null && anchor !== undefined && !hasLines(diffLineSource(fileDiff, selection.side ?? 'additions'), anchor.code.split('\n'))
    ));
};

const branchName = (current: string | null | undefined): string | null => current?.trim() || null;

export function useKeptComments(directory: string, path: string, scope: string | undefined) {
    const runtimeKey = getRuntimeKey();
    return React.useMemo(() => {
        if (scope === undefined || !directory) return null;
        const place = { directory, path, scope };
        return {
            place,
            line: { store: diffCommentStore, place: commentPlace(runtimeKey, place, 'line') },
            wholeFile: { store: diffCommentStore, place: commentPlace(runtimeKey, place, 'whole-file') },
        };
    }, [directory, path, runtimeKey, scope]);
}

export function useKeepCommentedDiff(place: DiffPlace | null, file: FileEntry | null, diff: DiffData | null): boolean {
    const runtimeKey = getRuntimeKey();
    const unfinished = useStore(diffCommentStore, (state) => place !== null && holdsComment(state.fields, runtimeKey, place));
    const branch = useGitStore((state) => (place ? branchName(state.directories.get(place.directory)?.status?.current) : null));
    const sessionId = useSessionUIStore((state) => state.currentSessionId);
    const held = useStore(diffCommentStore, (state) => place !== null && sessionHoldsComment(sessionId, state.fields, runtimeKey, place));
    React.useEffect(() => {
        if (!held || !place || !file || !diff || file.keptDiff || (isEmptyDiff(diff) && !file.previousPath)) return;
        keepDiff({ ...place, runtimeKey, branch, sessionId, diff, file: { ...file, keptDiff: diff } });
    }, [branch, diff, file, held, place, runtimeKey, sessionId]);
    return unfinished;
}

const ofSession = (kept: readonly KeptDiff[], runtimeKey: string, sessionId: string | null): readonly KeptDiff[] => (
    kept.filter((entry) => entry.runtimeKey === runtimeKey && entry.sessionId === sessionId)
);

export const getKeptDiffs = (): readonly KeptDiff[] => (
    ofSession(keptDiffStore.getState().kept, getRuntimeKey(), useSessionUIStore.getState().currentSessionId)
);

export function useKeptDiffs(): readonly KeptDiff[] {
    const runtimeKey = getRuntimeKey();
    const sessionId = useSessionUIStore((state) => state.currentSessionId);
    const kept = useStore(keptDiffStore, (state) => state.kept);
    return React.useMemo(() => ofSession(kept, runtimeKey, sessionId), [kept, runtimeKey, sessionId]);
}

export const keptOn = (kept: readonly KeptDiff[], directory: string | null | undefined, branch: string | null | undefined, scope?: string): KeptDiff[] => (
    kept.filter((entry) => entry.directory === directory && entry.branch === branchName(branch) && (scope === undefined || entry.scope === scope))
);

export function useKeptDiff(place: DiffPlace | null): KeptDiff | null {
    const branch = useGitStore((state) => (place ? state.directories.get(place.directory)?.status?.current : null));
    const kept = useKeptDiffs();
    return place ? keptOn(kept, place.directory, branch, place.scope).find((entry) => entry.path === place.path) ?? null : null;
}

export function useRepositoriesWithKept<R extends { directory: string; branch: string | null }>(
    repositories: readonly R[],
    listed: { withFiles: readonly R[]; withoutChanges: readonly R[] },
): { withFiles: readonly R[]; withoutChanges: readonly R[] } {
    const kept = useKeptDiffs();
    const { withFiles: changed, withoutChanges } = listed;
    return React.useMemo(() => {
        const holding = new Set(withoutChanges.filter((repository) => keptOn(kept, repository.directory, repository.branch).some((entry) => WORKING_SCOPES.has(entry.scope))));
        if (holding.size === 0) return { withFiles: changed, withoutChanges };
        return {
            withFiles: repositories.filter((repository) => changed.includes(repository) || holding.has(repository)),
            withoutChanges: withoutChanges.filter((repository) => !holding.has(repository)),
        };
    }, [changed, kept, repositories, withoutChanges]);
}
