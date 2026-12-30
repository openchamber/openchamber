import React from 'react';
import { useRequestedCommitComparison } from '@/hooks/useRequestedCommitComparison';
import { usePullRequestComparison } from '@/hooks/usePullRequestComparison';
import { useGitComparison, type GitComparisonSource } from '@/hooks/useGitComparison';
import { useGitStore } from '@/stores/useGitStore';
import { useGitBaseBranchStore } from '@/stores/useGitBaseBranchStore';
import { useBranchComparisonBase } from '@/hooks/useBranchComparisonBase';
import { useBranchPullRequestRequest } from '@/hooks/useBranchPullRequestRequest';
import {
    branchPathRevisions, canChooseBranchBase, coerceDiffScope, isBranchScopeAvailable, isBranchScopeDefinitelyUnavailable, isBranchScopeOffered, useRangeKeyedCache,
    useBoundedDirectoryRetry,
} from '../branchDiffScope';
import { statusToGitCode } from '../turnSnapshotDiff';
import { DOCUMENT_DATA_URL, isDocumentVersions } from '../files/documentVersions';
import { getImageMimeType, hasFileVersionsDiff, isImageFile, isOfficePreviewFile } from '@/lib/toolHelpers';
import { useComparisonReview } from '@/components/review/useChangeRequestReview';
import { useChangeRequestTerm } from '@/lib/source-control/providers/registry';
import { isVSCodeRuntime } from '@/lib/desktop';
import { usePullRequestSelectionStore } from '@/stores/usePullRequestSelectionStore';
import { useLastTurnDiff } from '../useLastTurnDiff';
import { diffCommentOriginFromSource, diffCommentOriginKey } from '@/lib/diffCommentOrigin';
import type { FileEntry, DiffData, DiffScope, ComparisonDiffResult, DiffViewProps } from './types';
import { EMPTY_COMPARISON_DIFF, isNewStatusFile, isStagedStatusFile, isWorkingStatusFile, createComparisonDiffFromPatch, createComparisonDiffFromVersions, COMPARISON_ENTRY_RULES, diffDataOfTurn } from './diffData';
import { filesLeftOut, withFiles } from './changedFiles';
import { keptOn, useKeptDiffs } from './keptDiffs';
import { FULL_CONTEXT_DIFF_LINES, DEFAULT_CONTEXT_DIFF_LINES } from './diffContextLines';
import { STACKED_DIFF_WINDOW_THRESHOLD } from './StackedDiffWindow';
import type { GitAPI, GitStatus } from '@/lib/api/types';
import type { useRepositoryBinding } from '@/lib/source-control/repository-binding';
import type { useI18n } from '@/lib/i18n';

const BRANCH_METADATA_MAX_ATTEMPTS = 3;

const GENERIC_DATA_URL_PREFIX = 'data:application/octet-stream;';

export const withImageMimeType = (dataUrl: string, filePath: string): string => (
    dataUrl.startsWith(GENERIC_DATA_URL_PREFIX) && isImageFile(filePath)
        ? `data:${getImageMimeType(filePath)};${dataUrl.slice(GENERIC_DATA_URL_PREFIX.length)}`
        : dataUrl
);

export const isCompleteImageVersions = ({ original, modified }: { original: string; modified: string }, status: string | undefined): boolean => (
    (status === 'A' ? original === '' : DOCUMENT_DATA_URL.test(original))
    && (status === 'D' ? modified === '' : DOCUMENT_DATA_URL.test(modified))
);

interface DiffViewComparisonsOptions {
    currentSessionId: string | null;
    rootDirectory: string | undefined;
    activeDiffScope: DiffScope;
    status: GitStatus | null;
    effectiveDirectory: string | undefined;
    binding: ReturnType<typeof useRepositoryBinding>;
    setActiveDiffScope: React.Dispatch<React.SetStateAction<DiffScope>>;
    fetchBranches: ReturnType<typeof useGitStore.getState>['fetchBranches'];
    git: GitAPI;
    isGitRepo: boolean | null;
    expandedFiles: ReadonlySet<string>;
    liveStackedFiles?: ReadonlySet<string>;
    t: ReturnType<typeof useI18n>['t'];
    visible: boolean;
    onDiffScopeChange: DiffViewProps['onDiffScopeChange'];
    diffScope: DiffScope | null;
    turnId?: string;
    commitLimit?: number;
    allRefs?: boolean;
    commentSurface: 'panel:' | 'tab:';
    commentJump?: { commitHash: string | null; branchBase: string | null };
}

export function useDiffViewComparisons({
    currentSessionId, rootDirectory, visible, activeDiffScope, status, effectiveDirectory, binding, setActiveDiffScope,
    onDiffScopeChange, fetchBranches, git, isGitRepo, diffScope, turnId, expandedFiles, liveStackedFiles, t, commitLimit, allRefs, commentJump, commentSurface,
}: DiffViewComparisonsOptions) {
    const {
        diffs: lastTurnDiffs,
        count: turnFileCount,
        loaded: turnDiffLoaded,
        settled: turnDiffSettled,
        error: turnDiffError,
        retry: retryTurnDiff,
    } = useLastTurnDiff(currentSessionId, rootDirectory ?? undefined, { enabled: visible, live: activeDiffScope === 'turn', from: activeDiffScope === 'turn' ? turnId : undefined });

    const lastTurnDiffData = React.useMemo(() => {
        const map = new Map<string, DiffData>();
        for (const diff of lastTurnDiffs) {
            if (diff.file) map.set(diff.file, diffDataOfTurn(diff.file, diff));
        }
        return map;
    }, [lastTurnDiffs]);

    const workingFileCount = React.useMemo(() => {
        if (!status?.files) return 0;
        return status.files.filter(isWorkingStatusFile).length;
    }, [status]);

    const stagedFileCount = React.useMemo(() => {
        if (!status?.files) return 0;
        return status.files.filter(isStagedStatusFile).length;
    }, [status]);

    const currentBranch = status?.current ?? null;
    const requestedPr = usePullRequestSelectionStore((state) => (effectiveDirectory ? state.diffRequests.get(effectiveDirectory) : undefined));
    const prComparison = usePullRequestComparison(effectiveDirectory ?? null, currentBranch, binding.contexts[0] ?? null, visible && activeDiffScope === 'pr' && !isVSCodeRuntime(), requestedPr);
    const pullRequestContext = prComparison.readContext;
    const selectedPr = prComparison.selectedSource;
    const prChangeRequestTerm = useChangeRequestTerm(prComparison.provider);
    React.useEffect(() => {
        if (!effectiveDirectory || !requestedPr || !status || selectedPr !== requestedPr) return;
        usePullRequestSelectionStore.getState().settleDiffRequest(effectiveDirectory, requestedPr);
    }, [effectiveDirectory, requestedPr, selectedPr, status]);
    const {
        commitComparison, selectedCommitHash, chooseCommit,
    } = useRequestedCommitComparison({
        directory: effectiveDirectory ?? null,
        branch: currentBranch,
        enabled: visible && activeDiffScope === 'commit' && !isVSCodeRuntime(),
        requestedHash: commentJump?.commitHash,
        commitLimit,
        allRefs,
    });
    React.useEffect(() => {
        if ((activeDiffScope === 'commit' || activeDiffScope === 'pr') && isVSCodeRuntime()) {
            setActiveDiffScope('working');
            onDiffScopeChange?.('working');
        }
    }, [activeDiffScope, onDiffScopeChange]);
    const branches = useGitStore((state) => (effectiveDirectory ? state.directories.get(effectiveDirectory)?.branches ?? null : null));
    const isLoadingBranches = useGitStore((state) => (effectiveDirectory ? state.directories.get(effectiveDirectory)?.isLoadingBranches ?? false : false));

    const startBranchMetadataFetch = React.useCallback(() => {
        if (effectiveDirectory) {
            void fetchBranches(effectiveDirectory, git);
        }
    }, [effectiveDirectory, fetchBranches, git]);
    const branchMetadataExhausted = useBoundedDirectoryRetry(
        effectiveDirectory ?? null,
        visible && isGitRepo !== false,
        isLoadingBranches,
        Boolean(branches),
        startBranchMetadataFetch,
        BRANCH_METADATA_MAX_ATTEMPTS
    );

    const setBaseOverride = useGitBaseBranchStore((state) => state.setOverride);
    const clearBaseOverride = useGitBaseBranchStore((state) => state.clearOverride);
    const remoteNames = React.useMemo(
        () => new Set(binding.read?.repository.remotes.map((remote) => remote.name) ?? []),
        [binding.read]
    );
    const readContext = binding.contexts[0] ?? null;
    const primaryRemote = readContext?.primaryRemote;
    const {
        base: qualifiedBranchBase, source: branchBaseSource, resolved: isBranchBaseResolved, revision: branchRevision, shownBaseMissing,
    } = useBranchComparisonBase(
        effectiveDirectory ?? null,
        currentBranch,
        visible && !isVSCodeRuntime() && isGitRepo !== false,
        { branches, remoteNames, primaryRemote, readContext },
        commentJump?.branchBase,
    );
    const asksBranchPullRequest = visible && !isVSCodeRuntime() && isGitRepo !== false;
    useBranchPullRequestRequest(asksBranchPullRequest ? effectiveDirectory ?? null : null, asksBranchPullRequest ? currentBranch : null, binding);
    const branchNames = branches?.all ?? [];
    const hasResolvedBranchBase = isBranchScopeAvailable(currentBranch, qualifiedBranchBase);
    const canChooseBase = qualifiedBranchBase === null
        && canChooseBranchBase(currentBranch, branchNames, primaryRemote);
    const showBranchOption = !isVSCodeRuntime()
        && isBranchScopeOffered(currentBranch, qualifiedBranchBase, branchNames, primaryRemote);
    const keepChosenBranch = diffScope === 'branch' && canChooseBase;
    React.useEffect(() => {
        if (diffScope === null && !isVSCodeRuntime() && hasResolvedBranchBase) setActiveDiffScope('branch');
    }, [diffScope, hasResolvedBranchBase]);
    const isBranchStatusResolved = status !== null;
    const branchScopeDefinitelyUnavailable = isVSCodeRuntime()
        || isGitRepo === false
        || branchMetadataExhausted
        || isBranchScopeDefinitelyUnavailable(
            currentBranch,
            qualifiedBranchBase,
            isBranchStatusResolved,
            isBranchBaseResolved && binding.status === 'ready' && !keepChosenBranch
        );
    const [comparisonRetryRevision, setComparisonRetryRevision] = React.useState(0);

    React.useEffect(() => {
        const coercedScope = coerceDiffScope(activeDiffScope, !branchScopeDefinitelyUnavailable);
        if (coercedScope !== activeDiffScope) {
            setActiveDiffScope(coercedScope);
            if (coercedScope === 'working' && diffScope !== null) {
                onDiffScopeChange?.('working');
            }
        }
    }, [activeDiffScope, branchScopeDefinitelyUnavailable, diffScope, onDiffScopeChange]);

    const comparisonSource = React.useMemo<GitComparisonSource | null>(() => {
        if (activeDiffScope === 'pr') return prComparison.diffUnavailable ? null : selectedPr;
        if (activeDiffScope === 'commit' && selectedCommitHash) return { kind: 'commit', hash: selectedCommitHash };
        if (activeDiffScope === 'branch' && qualifiedBranchBase && currentBranch) {
            return { kind: 'branch', baseRef: qualifiedBranchBase, headRef: currentBranch };
        }
        return null;
    }, [activeDiffScope, qualifiedBranchBase, currentBranch, selectedCommitHash, selectedPr, prComparison.diffUnavailable]);
    const selectedPrHead = selectedPr ? prComparison.prs.find((pr) => pr.number === selectedPr.number)?.headSha : undefined;
    const commentOrigin = React.useMemo(
        () => diffCommentOriginFromSource(comparisonSource, { provider: prComparison.provider, revision: selectedPrHead }, effectiveDirectory),
        [comparisonSource, effectiveDirectory, prComparison.provider, selectedPrHead],
    );
    const {
        review: changeRequestReview, provider: reviewProvider,
    } = useComparisonReview(prComparison, effectiveDirectory, visible && activeDiffScope === 'pr' && !isVSCodeRuntime());
    const comparison = useGitComparison(effectiveDirectory ?? null, comparisonSource, visible && !isVSCodeRuntime(), activeDiffScope === 'branch' ? branchRevision : '', prComparison.readContext, prComparison.provider);
    const { files: comparisonFiles, fetchDiff: loadComparisonDiff, fetchFullFile: loadComparisonFullFile, fetchVersions: loadComparisonVersions } = comparison;
    const commitFiles = activeDiffScope === 'commit' ? comparison.files : null;
    const commitFilesError = activeDiffScope === 'commit' ? comparison.error : null;
    const branchFiles = activeDiffScope === 'branch' ? comparison.files : null;
    const branchFilesError = activeDiffScope === 'branch' ? comparison.error : null;

    const comparisonRangeKey = comparison.files ? (activeDiffScope === 'pr'
        ? JSON.stringify([comparison.key, comparison.revision]) : comparison.key) : null;
    const windowedLiveFiles = liveStackedFiles && (comparison.files?.length ?? 0) >= STACKED_DIFF_WINDOW_THRESHOLD
        ? liveStackedFiles : null;
    const comparisonPathsKey = React.useMemo(() => {
        if (!comparisonRangeKey) return '';
        const paths = windowedLiveFiles
            ? [...windowedLiveFiles].filter((path) => expandedFiles.has(path))
            : [...expandedFiles];
        return paths.sort().join('\0');
    }, [comparisonRangeKey, expandedFiles, windowedLiveFiles]);

    const fetchComparisonDiffEntry = React.useCallback(
        async (filePath: string, fullContext = false): Promise<ComparisonDiffResult> => {
            try {
                if (isOfficePreviewFile(filePath)) {
                    const versions = await loadComparisonVersions(filePath);
                    return {
                        status: 'ready',
                        data: isDocumentVersions(versions.original, versions.modified)
                            ? { ...versions, contextMode: 'full' }
                            : { original: '', modified: '', isBinary: true, contextMode: 'full' },
                    };
                }
                if (isImageFile(filePath)) {
                    const status = comparisonFiles?.find((file) => file.path === filePath)?.status;
                    const versions = await loadComparisonVersions(filePath).catch(() => null);
                    if (versions && isCompleteImageVersions(versions, status)) {
                        return {
                            status: 'ready',
                            data: {
                                original: withImageMimeType(versions.original, filePath),
                                modified: withImageMimeType(versions.modified, filePath),
                                contextMode: 'full',
                            },
                        };
                    }
                }
                const response = await loadComparisonDiff(filePath, fullContext ? FULL_CONTEXT_DIFF_LINES : DEFAULT_CONTEXT_DIFF_LINES);
                return createComparisonDiffFromPatch(filePath, response.diff, fullContext ? 'full' : 'patch');
            } catch (error) {
                return { status: 'error', message: error instanceof Error ? error.message : t('diffView.state.failedToLoadDiff') };
            }
        },
        [comparisonFiles, loadComparisonDiff, loadComparisonVersions, t]
    );
    const fetchComparisonFullFileEntry = React.useCallback(
        async (filePath: string): Promise<ComparisonDiffResult> => {
            try {
                if (hasFileVersionsDiff(filePath)) {
                    const entry = await fetchComparisonDiffEntry(filePath);
                    const showsTextPatch = entry.status === 'large' || (entry.status === 'ready' && entry.data.fileDiff !== undefined);
                    return showsTextPatch ? { status: 'error', message: t('diffView.state.failedToLoadDiff') } : entry;
                }
                const { original, modified } = await loadComparisonFullFile(filePath);
                return createComparisonDiffFromVersions(filePath, original, modified, 0);
            } catch (error) {
                return { status: 'error', message: error instanceof Error ? error.message : t('diffView.state.failedToLoadDiff') };
            }
        },
        [fetchComparisonDiffEntry, loadComparisonFullFile, t]
    );
    const loadFullComparisonDiff = React.useMemo(
        () => activeDiffScope === 'branch' || activeDiffScope === 'commit'
            ? (filePath: string) => fetchComparisonDiffEntry(filePath, true)
            : activeDiffScope === 'pr'
            ? fetchComparisonFullFileEntry
            : undefined,
        [activeDiffScope, fetchComparisonDiffEntry, fetchComparisonFullFileEntry]
    );
    const readComparisonPatch = React.useMemo(
        () => activeDiffScope === 'branch' || activeDiffScope === 'commit'
            ? async (filePath: string, contextLines: number) => (await loadComparisonDiff(filePath, contextLines)).diff
            : undefined,
        [activeDiffScope, loadComparisonDiff]
    );

    const branchDiffRevisions = React.useMemo(
        () => activeDiffScope === 'branch' ? branchPathRevisions(branchFiles, branchRevision) : undefined,
        [activeDiffScope, branchFiles, branchRevision]
    );
    const comparisonDiffData = useRangeKeyedCache<ComparisonDiffResult>(
        comparisonRangeKey ? comparison.key : null,
        visible ? comparisonPathsKey : '',
        comparisonRangeKey ? fetchComparisonDiffEntry : null,
        EMPTY_COMPARISON_DIFF,
        JSON.stringify([activeDiffScope === 'pr' ? comparison.revision : 0, comparisonRetryRevision]),
        branchDiffRevisions,
        COMPARISON_ENTRY_RULES
    );

    const branchFileCount = branchFiles?.length ?? null;

    const gitFiles: FileEntry[] = React.useMemo(() => {
        if (activeDiffScope === 'commit' || activeDiffScope === 'pr') {
            return (comparison.files ?? []).map((file) => ({
                path: file.path, index: '', working_dir: file.status, previousPath: file.previousPath,
                insertions: file.insertions, deletions: file.deletions, isNew: file.status === 'A',
            }));
        }
        if (activeDiffScope === 'branch') {
            return (branchFiles ?? [])
                .map((file) => ({
                    path: file.path,
                    index: '',
                    working_dir: file.status,
                    previousPath: file.previousPath,
                    insertions: 0,
                    deletions: 0,
                    isNew: file.status === 'A',
                }))
                .sort((a, b) => a.path.localeCompare(b.path));
        }

        if (activeDiffScope === 'turn') {
            return lastTurnDiffs
                .map((diff) => ({
                    path: diff.file ?? '',
                    index: '',
                    working_dir: statusToGitCode(diff.status),
                    insertions: diff.additions ?? 0,
                    deletions: diff.deletions ?? 0,
                    isNew: diff.status === 'added',
                }))
                .filter((file) => file.path)
                .sort((a, b) => a.path.localeCompare(b.path));
        }

        if (!status?.files) return [];
        const diffStats = status.diffStats;
        const includeFile = activeDiffScope === 'staged'
            ? isStagedStatusFile
            : activeDiffScope === 'working'
                ? isWorkingStatusFile
                : () => true;

        const statsForFile = (filePath: string): { insertions: number; deletions: number } => {
            const staged = diffStats?.staged?.[filePath];
            const working = diffStats?.working?.[filePath];
            if (activeDiffScope === 'staged') {
                return { insertions: staged?.insertions ?? 0, deletions: staged?.deletions ?? 0 };
            }
            if (activeDiffScope === 'working') {
                return { insertions: working?.insertions ?? 0, deletions: working?.deletions ?? 0 };
            }
            return {
                insertions: (staged?.insertions ?? 0) + (working?.insertions ?? 0),
                deletions: (staged?.deletions ?? 0) + (working?.deletions ?? 0),
            };
        };

        return status.files
            .filter(includeFile)
            .map((file) => {
                const stats = statsForFile(file.path);
                return {
                    ...file,
                    insertions: stats.insertions,
                    deletions: stats.deletions,
                    isNew: isNewStatusFile(file),
                };
            })
            .sort((a, b) => a.path.localeCompare(b.path));
    }, [activeDiffScope, branchFiles, comparison.files, lastTurnDiffs, status]);

    const commentScope = commentSurface + (commentOrigin ? diffCommentOriginKey(commentOrigin)
        : activeDiffScope === 'turn' ? JSON.stringify(['turn', currentSessionId, turnId]) : activeDiffScope);
    const keptDiffs = useKeptDiffs();
    const listsFiles = activeDiffScope !== 'turn' && (activeDiffScope === 'branch' || activeDiffScope === 'commit' || activeDiffScope === 'pr' ? comparison.files !== null : status !== null);
    const keptHere = React.useMemo(
        () => keptOn(keptDiffs, effectiveDirectory, currentBranch, commentScope),
        [commentScope, currentBranch, effectiveDirectory, keptDiffs],
    );
    const commentedPaths = React.useMemo(() => new Set(keptHere.map((kept) => kept.path)), [keptHere]);
    const changedFiles = React.useMemo(() => {
        const leftOut = listsFiles ? filesLeftOut(gitFiles, keptHere) : [];
        return leftOut.length > 0 ? withFiles(gitFiles, leftOut) : gitFiles;
    }, [gitFiles, keptHere, listsFiles]);

    const changedFilePathsKey = React.useMemo(
        () => changedFiles.map((file) => file.path).join('\0'),
        [changedFiles],
    );

    return {
        lastTurnDiffs, turnFileCount, turnDiffLoaded, turnDiffSettled, turnDiffError, retryTurnDiff, lastTurnDiffData,
        workingFileCount, stagedFileCount, currentBranch, prComparison, pullRequestContext, selectedPr,
        prChangeRequestTerm, commitComparison, selectedCommitHash, chooseCommit, branches, setBaseOverride, clearBaseOverride,
        qualifiedBranchBase, branchBaseSource, isBranchBaseResolved, shownBaseMissing, showBranchOption, setComparisonRetryRevision,
        commentOrigin, changeRequestReview, reviewProvider, comparison, commitFiles, commitFilesError, branchFiles,
        branchFilesError, fetchComparisonDiffEntry, loadFullComparisonDiff, readComparisonPatch, comparisonDiffData, comparisonRangeKey, branchFileCount,
        comparisonPathRevisions: branchDiffRevisions, changedFiles, changedFilePathsKey, commentScope, commentedPaths,
    };
}
