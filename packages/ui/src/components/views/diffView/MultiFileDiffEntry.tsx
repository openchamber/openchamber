import React from 'react';
import { useUIStore } from '@/stores/useUIStore';
import { useGitStore } from '@/stores/useGitStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { cn } from '@/lib/utils';
import { type GitSubmoduleState } from '@/lib/api/types';
import { GitPathUnavailableError } from '@/lib/api/git-path-diff';
import { toast } from '@/components/ui';
import { hasFileVersionsDiff } from '@/lib/toolHelpers';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { DiffViewToggle } from '@/components/chat/message/DiffViewToggle';
import { type DiffViewMode } from '@/components/chat/message/types';
import { type ContextExpansionRequest, type DiffFindWordRequest, type DiffHunkActions, type PierreDiffViewerHandle } from '../PierreDiffViewer';
import { HunkActions, type HunkBusyState, type HunkDiffAction } from '../git/HunkActions';
import { ChangedPathLabel } from '../git/ChangedPathLabel';
import { describeChange, isConflictedStatusFile } from '../git/changeStatus';
import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { ReviewFileMark } from '@/components/review/ReviewFileMark';
import { FileReviewedButton } from '../FileReviewedButton';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { sessionEvents } from '@/lib/sessionEvents';
import { useI18n } from '@/lib/i18n';
import { useDeviceInfo } from '@/lib/device';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { extractHunkPatch, haveMatchingPatchVersions, getPatchHunkAnchors } from '@/lib/diff/patchFileDiff';
import { type DiffCommentOrigin } from '@/lib/diffCommentOrigin';
import { useWholeFileComment, WholeFileCommentButton } from '@/components/comments';
import type { FileEntry, DiffContextMode, DiffData, DiffLoadFailure, ComparisonDiffResult, DiffFindReveal } from './types';
import { toAbsolutePath, createTextDiffDataFromPatch, comparisonResultDiffData, formatDiffTotals, keepCommentedDiff } from './diffData';
import { InlineDiffViewer } from './InlineDiffViewer';
import { leavesCommentOut, useKeepCommentedDiff, useKeptComments } from './keptDiffs';
import { isDesktopShell } from '@/lib/desktop';
import { useTrueFor } from '@/hooks/useTrueFor';
import { ZoneClosingContext } from '@/components/layout/zoneInteractiveContext';
import { NestedRepositoryChanges } from './NestedRepositoryChanges';
import { useWholeFileColors, type ReadPatch } from '@/hooks/useWholeFileColors';
import { LARGE_DIFF_CHANGED_LINES, FULL_CONTEXT_DIFF_LINES, DEFAULT_CONTEXT_DIFF_LINES } from './diffContextLines';

const DIFF_REQUEST_TIMEOUT_MS = 15000;
const HIDDEN_DIFF_RELEASE_MS = 30_000;
const FILE_ACTIONS_MASK = '[--file-actions-mask:linear-gradient(var(--oc-to-inline-end),#000_calc(100%_-_var(--file-actions-w)_-_0.75rem),transparent_calc(100%_-_var(--file-actions-w)_+_var(--file-actions-end-padding,0.75rem)))]';
const FILE_ACTIONS_MASK_ON_REVEAL_CLASS = [
    'group-hover/header:[mask-image:var(--file-actions-mask)]',
    'group-has-[:focus-visible]/header:[mask-image:var(--file-actions-mask)]',
    'group-focus-visible/header:[mask-image:var(--file-actions-mask)]',
].join(' ');
const END_SLOTS_OFFSET = ['end-0 pe-3', 'end-11', 'end-19'] as const;
const FILE_ACTIONS_REVEAL_CLASS = 'pointer-events-none opacity-0 group-hover/header:pointer-events-auto group-hover/header:opacity-100 group-has-[:focus-visible]/header:pointer-events-auto group-has-[:focus-visible]/header:opacity-100 group-focus-visible/header:pointer-events-auto group-focus-visible/header:opacity-100';
interface MultiFileDiffEntryProps {
    visible?: boolean;
    directory: string;
    file: FileEntry;
    layout: 'inline' | 'side-by-side';
    wrapLines: boolean;
    hideWhitespace?: boolean;
    isSelected: boolean;
    isExpanded: boolean;
    isMounted: boolean;
    onSelect: (path: string) => void;
    onExpandedChange: (path: string, expanded: boolean) => void;
    retentionRef?: React.Ref<boolean>;
    headerRef?: React.Ref<HTMLDivElement>;
    registerSectionRef: (path: string, node: HTMLDivElement | null) => void;
    showOpenInEditorAction?: boolean;
    isOpeningInEditor?: boolean;
    onOpenInEditor?: (filePath: string, diffData: DiffData | null) => void;
    staged?: boolean;
    loadFullFiles?: boolean;
    initialDiffData?: DiffData | null;
    comparisonDiff?: ComparisonDiffResult;
    commentOrigin?: DiffCommentOrigin;
    commentLabel?: string;
    commentScope?: string;
    onRetryComparisonDiff?: () => void;
    loadFullComparisonDiff?: (filePath: string) => Promise<ComparisonDiffResult>;
    readComparisonPatch?: (filePath: string, contextLines: number) => Promise<string>;
    fullContext?: boolean;
    readOnlyActions?: boolean;
    hunkActionsEnabled?: boolean;
    onHunkAction?: (path: string, action: HunkDiffAction) => void;
    contentRevision?: number;
    registerViewerRef?: (path: string, handle: PierreDiffViewerHandle | null) => void;
    onFindWordRequest?: (path: string, request: DiffFindWordRequest) => void;
    onFullContextChange?: (path: string, full: boolean) => void;
    findReveal?: DiffFindReveal | null;
    trailingAction?: React.ReactNode;
    extraFileActions?: React.ReactNode;
    singleFile?: boolean;
    isReviewed?: boolean;
    onToggleReviewed?: (path: string, diffData: DiffData | null) => void;
}

function RestingDiffViewer({ hidden, ...viewer }: Omit<React.ComponentProps<typeof InlineDiffViewer>, 'suspended'> & { hidden: boolean }) {
    const zoneClosing = React.useContext(ZoneClosingContext);
    const longHidden = useTrueFor(hidden && !zoneClosing, HIDDEN_DIFF_RELEASE_MS);
    return <InlineDiffViewer {...viewer} suspended={isDesktopShell() ? longHidden : undefined} />;
}

export const MultiFileDiffEntry = React.memo<MultiFileDiffEntryProps>(({
    visible = true,
    directory,
    file,
    layout,
    wrapLines,
    hideWhitespace = false,
    isSelected,
    isExpanded,
    isMounted,
    onSelect,
    onExpandedChange,
    retentionRef,
    headerRef,
    registerSectionRef,
    showOpenInEditorAction = false,
    isOpeningInEditor = false,
    onOpenInEditor,
    staged = false,
    loadFullFiles: loadAllFullFiles = false,
    initialDiffData: givenDiffData = null,
    comparisonDiff: givenComparisonDiff,
    commentOrigin,
    commentLabel,
    commentScope,
    onRetryComparisonDiff,
    loadFullComparisonDiff,
    readComparisonPatch,
    fullContext: givenFullContext = false,
    readOnlyActions = false,
    hunkActionsEnabled = false,
    onHunkAction,
    contentRevision = 0,
    registerViewerRef,
    onFindWordRequest,
    onFullContextChange,
    findReveal = null,
    trailingAction: givenTrailingAction,
    extraFileActions: givenFileActions,
    singleFile = false,
    isReviewed = false,
    onToggleReviewed: givenToggleReviewed,
}) => {
    const keptDiff = file.keptDiff ?? null;
    const initialDiffData = keptDiff ?? givenDiffData;
    const rangeComparisonDiff = keptDiff ? undefined : givenComparisonDiff;
    const trailingAction = keptDiff ? null : givenTrailingAction;
    const extraFileActions = keptDiff ? null : givenFileActions;
    const onToggleReviewed = keptDiff ? undefined : givenToggleReviewed;
    const { t } = useI18n();
    const { git } = useRuntimeAPIs();
    const keptComments = useKeptComments(directory, file.path, commentScope);
    const wholeFileComment = useWholeFileComment({ fileLabel: commentLabel ?? file.path, origin: commentOrigin, kept: keptComments?.wholeFile });
    const isWholeFileCommentOpen = wholeFileComment.isOpen;
    const cachedDiff = useGitStore(
        React.useCallback((state) => {
            return state.directories.get(directory)?.diffCache.get(file.path) ?? null;
        }, [directory, file.path])
    );
    const setDiff = useGitStore((state) => state.setDiff);
    const beginDiffRead = useGitStore((state) => state.beginDiffRead);
    const fetchStatus = useGitStore((state) => state.fetchStatus);
    const setDiffFileLayout = useUIStore((state) => state.setDiffFileLayout);

    const [diffRetryNonce, setDiffRetryNonce] = React.useState(0);
    const [localDiffLoadFailure, setDiffLoadFailure] = React.useState<DiffLoadFailure | null>(null);
    const [isFetching, setIsLoading] = React.useState(false);
    const [fullComparisonDiff, setFullComparisonDiff] = React.useState<{ source: ComparisonDiffResult; result: ComparisonDiffResult } | null>(null);
    const comparisonDiff = fullComparisonDiff !== null && fullComparisonDiff.source === rangeComparisonDiff ? fullComparisonDiff.result : rangeComparisonDiff;
    const canLoadFullFile = Boolean(directory) && !initialDiffData && (!rangeComparisonDiff || Boolean(loadFullComparisonDiff));

    const diffLoadFailure = React.useMemo<DiffLoadFailure | null>(() => {
        if (keptDiff) return null;
        if (!comparisonDiff) return localDiffLoadFailure;
        return comparisonDiff.status === 'error' ? { kind: 'error', message: comparisonDiff.message } : null;
    }, [comparisonDiff, keptDiff, localDiffLoadFailure]);
    const isLoading = comparisonDiff ? comparisonDiff.status === 'loading' : isFetching;
    const [hunkAction, setHunkAction] = React.useState<HunkBusyState>(null);
    const mutationInFlight = React.useRef(false);
    const [canonicalPatch, setCanonicalPatch] = React.useState<{ side: string; scope: string; patch: string; submodule: GitSubmoduleState | null } | null>(null);
    const rangeComparisonDiffRef = React.useRef(rangeComparisonDiff);
    rangeComparisonDiffRef.current = rangeComparisonDiff;
    const [forcedLarge, setForcedLarge] = React.useState<{ source: ComparisonDiffResult | undefined } | null>(null);
    if (forcedLarge?.source?.status === 'loading' && rangeComparisonDiff && rangeComparisonDiff.status !== 'loading') {
        setForcedLarge({ source: rangeComparisonDiff });
    }
    const forceRenderLarge = forcedLarge !== null && forcedLarge.source === rangeComparisonDiff;
    const [approvedFull, setApprovedFull] = React.useState<ComparisonDiffResult | null>(null);
    const fullAwaitsApproval = comparisonDiff !== rangeComparisonDiff && comparisonDiff?.status === 'large' && approvedFull !== comparisonDiff;
    const renderLarge = keptDiff !== null || (comparisonDiff !== rangeComparisonDiff && comparisonDiff?.status === 'large' ? !fullAwaitsApproval : forceRenderLarge);
    const [hasUnsavedComment, setHasUnsavedComment] = React.useState(false);
    const [localDiffData, setLocalDiffData] = React.useState<DiffData | null>(null);
    const [stagedDiffData, setStagedDiffData] = React.useState<DiffData | null>(null);
    const [contextExpansion, setContextExpansion] = React.useState<ContextExpansionRequest | null>(null);
    const [commentLineMissing, setCommentLineMissing] = React.useState(false);
    const fullContext = givenFullContext || commentLineMissing;
    const loadFullFiles = loadAllFullFiles || contextExpansion !== null || fullContext;
    const showsFullComparison = comparisonDiff !== rangeComparisonDiff && comparisonDiff?.status !== 'loading' && !fullAwaitsApproval;
    const findReadsFullContext = loadAllFullFiles || (rangeComparisonDiff
        ? showsFullComparison && (contextExpansion !== null || fullContext)
        : contextExpansion !== null || fullContext);
    React.useEffect(() => {
        if (!findReadsFullContext || !onFullContextChange) return;
        onFullContextChange(file.path, true);
        return () => onFullContextChange(file.path, false);
    }, [file.path, findReadsFullContext, onFullContextChange]);
    React.useEffect(() => {
        if (findReveal?.key === file.path) setForcedLarge({ source: rangeComparisonDiffRef.current });
    }, [file.path, findReveal]);
    const loadsFullComparison = contextExpansion !== null || fullContext;
    React.useEffect(() => {
        if (!loadsFullComparison || !loadFullComparisonDiff || !rangeComparisonDiff) return;
        if (rangeComparisonDiff.status !== 'ready' && !(rangeComparisonDiff.status === 'large' && forceRenderLarge)) return;
        if (fullComparisonDiff?.source === rangeComparisonDiff) return;
        let cancelled = false;
        void loadFullComparisonDiff(file.path).then((result) => {
            if (cancelled) return;
            if (result.status === 'error') {
                toast.error(result.message);
                setContextExpansion(null);
                return;
            }
            setFullComparisonDiff({ source: rangeComparisonDiff, result });
        });
        return () => {
            cancelled = true;
        };
    }, [contextExpansion, file.path, forceRenderLarge, fullContext, fullComparisonDiff, loadFullComparisonDiff, loadsFullComparison, rangeComparisonDiff]);
    const lastDiffRequestRef = React.useRef<string | null>(null);
    const sectionRef = React.useRef<HTMLDivElement | null>(null);

    const descriptor = React.useMemo(() => describeChange(file), [file]);
    const renderSideBySide = layout === 'side-by-side';
    const desiredContextMode: DiffContextMode = loadFullFiles ? 'full' : 'patch';
    const fileStatusKey = `${file.index}:${file.working_dir}:${file.previousPath ?? ''}:${file.insertions}:${file.deletions}`;
    const hunkEligible = hunkActionsEnabled && !readOnlyActions && !initialDiffData && !comparisonDiff && !hasFileVersionsDiff(file.path)
        && !isConflictedStatusFile(file);
    const patchSide = JSON.stringify([getRuntimeKey(), directory, file.path, staged]);
    const patchScope = JSON.stringify([patchSide, fileStatusKey, diffRetryNonce, contentRevision]);
    const actionPatch = canonicalPatch?.scope === patchScope ? canonicalPatch.patch : null;
    const actionSubmodule = canonicalPatch?.scope === patchScope ? canonicalPatch.submodule : null;
    const shownPatch = canonicalPatch?.side === patchSide ? canonicalPatch.patch : null;

    const largePatch = comparisonDiff?.status === 'large' ? comparisonDiff : null;
    const diffData = React.useMemo<DiffData | null>(() => {
        if (comparisonDiff) {
            if (comparisonDiff.status === 'large' && !renderLarge) return null;
            return comparisonResultDiffData(file.path, comparisonDiff);
        }
        if (initialDiffData) return initialDiffData;
        if (staged) return stagedDiffData;
        if (localDiffData) return localDiffData;
        if (!cachedDiff) return null;
        return { original: cachedDiff.original, modified: cachedDiff.modified, isBinary: cachedDiff.isBinary, submodule: cachedDiff.submodule, contextMode: 'full' };
    }, [comparisonDiff, cachedDiff, file.path, initialDiffData, localDiffData, renderLarge, staged, stagedDiffData]);
    const changedLineCount = largePatch ? largePatch.changedLines : file.insertions + file.deletions;
    const isLargeDiff = largePatch !== null || changedLineCount > LARGE_DIFF_CHANGED_LINES;

    const diffDataMatchesContextMode = diffData?.contextMode === desiredContextMode;
    const renameOnlyDiff = Boolean(
        diffData && file.previousPath && !diffData.isBinary && !diffData.submodule
        && diffData.fileDiff?.hunks.length === 0
    );

    const setSectionRef = React.useCallback((node: HTMLDivElement | null) => {
        sectionRef.current = node;
        registerSectionRef(file.path, node);
    }, [file.path, registerSectionRef]);

    const setViewerRef = React.useCallback((handle: PierreDiffViewerHandle | null) => {
        registerViewerRef?.(file.path, handle);
    }, [file.path, registerViewerRef]);

    const handleFindWordRequest = React.useCallback((request: DiffFindWordRequest) => {
        onFindWordRequest?.(file.path, request);
    }, [file.path, onFindWordRequest]);

    const handleOpenChange = React.useCallback((open: boolean) => {
        onExpandedChange(file.path, open);
    }, [file.path, onExpandedChange]);

    const handleSelect = React.useCallback(() => {
        onSelect(file.path);
    }, [file.path, onSelect]);

    const appliedStagedRef = React.useRef(staged);
    React.useEffect(() => {
        if (appliedStagedRef.current === staged) return;
        appliedStagedRef.current = staged;
        if (!staged) {
            setLocalDiffData(null);
        } else {
            setStagedDiffData(null);
        }

        setDiffLoadFailure(null);
        lastDiffRequestRef.current = null;
    }, [staged]);

    const commentPlace = keptComments?.place ?? null;
    const [lastKeptDiff, setLastKeptDiff] = React.useState<DiffData | null>(null);
    const hasComment = useKeepCommentedDiff(commentPlace, file, diffData);
    const hasCommentRef = React.useRef(hasComment);
    hasCommentRef.current = hasComment;
    const needsWholeFile = React.useMemo(() => (
        canLoadFullFile && hasComment && diffData !== null && leavesCommentOut(commentPlace, diffData)
    ), [canLoadFullFile, commentPlace, diffData, hasComment]);
    if (needsWholeFile && !commentLineMissing) setCommentLineMissing(true);

    const diffVersion = `${contentRevision}:${fileStatusKey}`;
    const [loadedVersion, setLoadedVersion] = React.useState(diffVersion);
    const isDiffCurrent = loadedVersion === diffVersion;
    if (keptDiff !== lastKeptDiff) {
        setLastKeptDiff(keptDiff);
        if (keptDiff) (staged ? setStagedDiffData : setLocalDiffData)(keptDiff);
        else setLoadedVersion('');
    }
    React.useEffect(() => {
        if (isDiffCurrent) return;
        setDiffLoadFailure(null);
        lastDiffRequestRef.current = null;
    }, [isDiffCurrent]);

    React.useEffect(() => {
        const isShown = visible && isExpanded && isMounted;
        if (!isShown && !((hasComment || isWholeFileCommentOpen) && diffData === null)) return;
        if (localDiffLoadFailure) return;
        if (!directory || comparisonDiff || initialDiffData || (diffData && diffDataMatchesContextMode && isDiffCurrent && (!hunkEligible || actionPatch !== null))) {
            lastDiffRequestRef.current = null;
            setIsLoading(false);
            return;
        }

        const requestKey = `${directory}::${file.path}::${staged ? 'staged' : 'unstaged'}::${fileStatusKey}::${desiredContextMode}::${diffRetryNonce}::${contentRevision}`;
        if (lastDiffRequestRef.current === requestKey) {
            return;
        }
        lastDiffRequestRef.current = requestKey;
        setDiffLoadFailure(null);
        setIsLoading(true);

        let cancelled = false;
        const runtimeKey = getRuntimeKey();
        const contextLines = loadFullFiles ? FULL_CONTEXT_DIFF_LINES : DEFAULT_CONTEXT_DIFF_LINES;
        const displayRequest = !git.getGitFileDiff || !git.getGitDiff
            ? Promise.reject(new Error(t('diffView.unavailable.missingTitle')))
            : hasFileVersionsDiff(file.path)
                ? git.getGitFileDiff(directory, { path: file.path, staged, previousPath: file.previousPath })
                : !loadFullFiles && actionPatch !== null
                    ? Promise.resolve({ diff: actionPatch, submodule: actionSubmodule })
            : git.getGitDiff(directory, { path: file.path, staged, contextLines, previousPath: file.previousPath });
        const canonicalRequest = hunkEligible && loadFullFiles && actionPatch === null && git.getGitDiff
            ? git.getGitDiff(directory, { path: file.path, staged, contextLines: DEFAULT_CONTEXT_DIFF_LINES, previousPath: file.previousPath }).then((response) => response.diff)
            : Promise.resolve(actionPatch);
        const endRead = staged ? undefined : beginDiffRead(directory, file.path);
        const fetchPromise = Promise.all([displayRequest, canonicalRequest]).finally(endRead);
        const timeoutMs = DIFF_REQUEST_TIMEOUT_MS;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs);
        });

        void Promise.race([fetchPromise, timeoutPromise])
            .then(([response, normalPatch]) => {
                if (cancelled || runtimeKey !== getRuntimeKey()) return;

                const patch = 'diff' in response && !loadFullFiles ? response.diff : normalPatch;
                if (hunkEligible && loadFullFiles && patch !== null && /^@@\s/m.test(patch)
                    && ('diff' in response && response.diff !== patch && !haveMatchingPatchVersions(response.diff, patch))) {
                    setCanonicalPatch(null);
                    throw new Error(t('diffView.hunk.unavailable'));
                }
                if (hunkEligible && patch !== null) setCanonicalPatch({ side: patchSide, scope: patchScope, patch, submodule: response.submodule });

                if ('diff' in response) {
                    const nextDiff = { ...createTextDiffDataFromPatch(file.path, response.diff, desiredContextMode), submodule: response.submodule };
                    if (desiredContextMode === 'patch' && leavesCommentOut(commentPlace, nextDiff)) {
                        setCommentLineMissing(true);
                        return;
                    }
                    if (staged) {
                        setStagedDiffData((shown) => keepCommentedDiff(shown, nextDiff, hasCommentRef.current));
                    } else {
                        setLocalDiffData((shown) => keepCommentedDiff(shown, nextDiff, hasCommentRef.current));
                    }
                } else {
                    const nextDiff = {
                        original: response.original ?? '',
                        modified: response.modified ?? '',
                        isBinary: response.isBinary,
                        submodule: response.submodule,
                        contextMode: 'full' as const,
                    };
                    if (staged) {
                        setStagedDiffData((shown) => keepCommentedDiff(shown, nextDiff, hasCommentRef.current));
                    } else {
                        setDiff(directory, file.path, nextDiff, runtimeKey);
                        setLocalDiffData((shown) => keepCommentedDiff(shown, nextDiff, hasCommentRef.current));
                    }
                }
                setLoadedVersion(diffVersion);
                setIsLoading(false);
            })
            .catch((error) => {
                if (cancelled || runtimeKey !== getRuntimeKey()) return;
                setIsLoading(false);
                if (error instanceof GitPathUnavailableError) {
                    setDiffLoadFailure({ kind: 'unavailable', reason: error.reason });
                    if (error.reason === 'path_not_found') void fetchStatus(directory, git, { force: true, silent: true });
                    return;
                }
                setDiffLoadFailure({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
            }).finally(() => clearTimeout(timeout));

        return () => {
            cancelled = true;
            endRead?.();
            clearTimeout(timeout);
            if (lastDiffRequestRef.current === requestKey) {
                lastDiffRequestRef.current = null;
            }
        };
    }, [actionPatch, actionSubmodule, beginDiffRead, contentRevision, diffVersion, hunkEligible, isDiffCurrent, patchScope, commentPlace, comparisonDiff, desiredContextMode, diffData, diffDataMatchesContextMode, diffRetryNonce, directory, fetchStatus, file.path, file.previousPath, fileStatusKey, git, hasComment, isWholeFileCommentOpen, initialDiffData, isExpanded, isMounted, loadFullFiles, localDiffLoadFailure, setDiff, staged, t, visible]);

    const isComparison = comparisonDiff !== undefined;
    const readWholePatch = React.useMemo<ReadPatch | null>(() => {
        if (!visible || !isExpanded || !isMounted || !directory || initialDiffData) return null;
        if (isComparison) return readComparisonPatch ? (contextLines) => readComparisonPatch(file.path, contextLines) : null;
        return async (contextLines) => {
            const response = await git.getGitDiff?.(directory, { path: file.path, staged, contextLines, previousPath: file.previousPath });
            return response?.diff ?? '';
        };
    }, [directory, file.path, file.previousPath, git, initialDiffData, isComparison, isExpanded, isMounted, readComparisonPatch, staged, visible]);
    const coloredDiff = useWholeFileColors({ scope: patchSide, filePath: file.path, shown: diffData, readPatch: readWholePatch });

    const handleToggle = React.useCallback(() => {
        handleOpenChange(!isExpanded);
        handleSelect();
    }, [handleOpenChange, handleSelect, isExpanded]);

    const invalidatePatch = React.useCallback(() => {
        setDiffLoadFailure(null);
        setCanonicalPatch(null);
        setLocalDiffData(null);
        setStagedDiffData(null);
        lastDiffRequestRef.current = null;
        setDiffRetryNonce((nonce) => nonce + 1);
    }, []);

    const discardConfirm = useConfirmDialog();
    const { confirm: confirmDiscard } = discardConfirm;
    const handleHunkAction = React.useCallback(async (hunkIndex: number, action: HunkDiffAction) => {
        if (!directory || !hunkEligible || isLoading || diffLoadFailure || mutationInFlight.current || hunkAction !== null) {
            return;
        }

        const hunkPatch = actionPatch ? extractHunkPatch(actionPatch, hunkIndex) : null;
        if (!hunkPatch) {
            toast.error(t('diffView.hunk.unavailable'));
            return;
        }

        if ((staged && action !== 'unstage') || (!staged && action === 'unstage')) return;
        if (action === 'discard' && !await confirmDiscard({
            title: t('diffView.hunk.discardDialogTitle'),
            message: t('diffView.hunk.discardDescription', { path: file.path }),
            object: file.path,
            action: t('diffView.hunk.discard'),
            destructive: true,
        })) return;
        if (mutationInFlight.current) return;
        mutationInFlight.current = true;
        const runtimeKey = getRuntimeKey();
        onHunkAction?.(file.path, action);
        setHunkAction({ index: hunkIndex, action });
        try {
            const hunkMutation = action === 'stage'
                ? git.stageGitHunk
                : action === 'unstage'
                    ? git.unstageGitHunk
                    : git.revertGitHunk;
            if (!hunkMutation) {
                toast.error(t('diffView.hunk.unsupported'));
                return;
            }
            await hunkMutation(directory, file.path, hunkPatch);
            if (runtimeKey !== getRuntimeKey()) return;
            invalidatePatch();
            sessionEvents.requestGitRefresh({ directory, paths: [file.path] });
            await fetchStatus(directory, git);
        } catch (error) {
            if (runtimeKey !== getRuntimeKey()) return;
            invalidatePatch();
            toast.error(error instanceof Error && error.message ? error.message : t('diffView.hunk.unavailable'));
        } finally {
            mutationInFlight.current = false;
            setHunkAction((current) => (current?.index === hunkIndex && current.action === action ? null : current));
        }
    }, [actionPatch, confirmDiscard, hunkEligible, isLoading, diffLoadFailure, directory, fetchStatus, file.path, git, hunkAction, invalidatePatch, onHunkAction, staged, t]);

    const hunkAnchors = React.useMemo(() => hunkEligible && shownPatch !== null ? getPatchHunkAnchors(shownPatch) : [], [shownPatch, hunkEligible]);
    const renderHunkActions = React.useCallback((index: number, revealed: boolean) => (
        <HunkActions index={index} revealed={revealed} staged={staged} busyHunk={hunkAction}
            disabled={isLoading || actionPatch === null || Boolean(diffLoadFailure)} onAction={handleHunkAction} />
    ), [actionPatch, diffLoadFailure, handleHunkAction, hunkAction, isLoading, staged]);
    const diffHunkActions = React.useMemo<DiffHunkActions | undefined>(() => hunkAnchors.length > 0
        ? { anchors: hunkAnchors, render: renderHunkActions } : undefined, [hunkAnchors, renderHunkActions]);

    const actionsPinned = wholeFileComment.isOpen || isOpeningInEditor;
    const reviewAtEnd = Boolean(onToggleReviewed);
    const reviewShortcut = useUIStore((state) => onToggleReviewed
        ? getEffectiveShortcutCombo('diff_review_next_file', state.shortcutOverrides)
        : undefined);
    const { hasTouchOnlyPointer } = useDeviceInfo();
    const reviewSlot = reviewAtEnd && (isReviewed || hasTouchOnlyPointer);
    const reviewInLane = reviewAtEnd && !reviewSlot;
    const [actionsArmed, setActionsArmed] = React.useState(false);
    const armActions = React.useCallback(() => setActionsArmed(true), []);
    const contextExpanding = contextExpansion !== null && diffData?.contextMode !== 'full';
    const keepMounted = actionsPinned || Boolean(wholeFileComment.cards) || wholeFileComment.hasUnfinished || hasUnsavedComment || contextExpanding || hunkAction !== null;
    React.useImperativeHandle(retentionRef, () => keepMounted, [keepMounted]);
    const [fileActionsElement, setFileActionsElement] = React.useState<HTMLSpanElement | null>(null);
    React.useLayoutEffect(() => {
        if (!fileActionsElement) return;
        const observer = new ResizeObserver((entries) => {
            const width = entries[entries.length - 1]?.borderBoxSize?.[0]?.inlineSize;
            if (width !== undefined) fileActionsElement.parentElement?.style.setProperty('--file-actions-w', `${Math.ceil(width)}px`);
        });
        observer.observe(fileActionsElement);
        return () => observer.disconnect();
    }, [fileActionsElement]);
    const reviewButton = onToggleReviewed ? (
        <FileReviewedButton
            reviewed={isReviewed}
            onToggle={() => onToggleReviewed(file.path, diffData)}
            compact
            shortcut={reviewShortcut ? formatShortcutForDisplay(reviewShortcut, '') : undefined}
        />
    ) : null;
    const fileActions = (
        <>
            {showOpenInEditorAction && onOpenInEditor ? (
                <ToolbarTooltipButton
                    label={t('diffView.actions.openFileInEditorAtChange')}
                    icon={isOpeningInEditor ? 'loader-4' : 'edit'}
                    iconClassName={isOpeningInEditor ? 'animate-spin' : undefined}
                    onClick={(event) => {
                        event.stopPropagation();
                        onOpenInEditor(file.path, diffData);
                    }}
                    disabled={isOpeningInEditor}
                />
            ) : null}
            <WholeFileCommentButton
                onClick={wholeFileComment.toggle}
                active={wholeFileComment.isOpen}
            />
            {singleFile ? (
                <DiffViewToggle
                    mode={renderSideBySide ? 'side-by-side' : 'unified'}
                    onModeChange={(mode: DiffViewMode) => {
                        const nextLayout: 'inline' | 'side-by-side' =
                            mode === 'side-by-side' ? 'side-by-side' : 'inline';
                        setDiffFileLayout(file.path, nextLayout);
                    }}
                />
            ) : null}
            {extraFileActions}
        </>
    );

    return (
        <div
            ref={setSectionRef}
            className="scroll-mt-9"
            data-diff-entry=""
            data-review-file-path={onToggleReviewed ? file.path : undefined}
            data-review-file-staged={onToggleReviewed && staged ? '' : undefined}
            data-review-file-directory={onToggleReviewed ? directory : undefined}
        >
            <div className={cn(
                isExpanded
                    ? 'sticky top-0 z-30 bg-[var(--surface-elevated)]/90 backdrop-blur-md supports-[backdrop-filter]:bg-[var(--surface-elevated)]/80'
                    : 'relative',
            )}>
                <div
                    ref={headerRef}
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={handleToggle}
                    onPointerEnter={armActions}
                    onPointerMove={actionsArmed ? undefined : armActions}
                    onFocus={armActions}
                    onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            handleToggle();
                        }
                    }}
                    className={cn(
                        'cursor-pointer',
                        'group/header relative isolate flex min-h-8 w-full min-w-0 items-center overflow-hidden px-3 py-1',
                        'bg-transparent',
                        'text-muted-foreground hover:text-foreground',
                        isSelected ? 'bg-[var(--interactive-selection)]/35' : null
                    )}
                >
                    <div className="absolute inset-0 -z-10 pointer-events-none group-hover/header:bg-[var(--interactive-hover)]/50" />
                    <div className={cn(
                        'grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-2',
                        FILE_ACTIONS_MASK,
                        (reviewSlot || trailingAction) && '[--file-actions-end-padding:0rem]',
                        actionsPinned ? '[mask-image:var(--file-actions-mask)]' : FILE_ACTIONS_MASK_ON_REVEAL_CLASS,
                        '[@media(hover:none)]:![mask-image:none]',
                    )}>
                    <div className="relative flex min-w-0 flex-1 items-center gap-2">
                        {!singleFile && (
                            <span className="flex size-5 items-center justify-center opacity-70 group-hover/header:opacity-100">
                                {isExpanded ? (
                                    <Icon name="arrow-down-s" className="size-4" />
                                ) : (
                                    <Icon name="arrow-right-s" className="size-4" />
                                )}
                            </span>
                        )}
                        <span
                            className="typography-micro font-semibold leading-none w-4 text-center uppercase"
                            style={{ color: descriptor.color }}
                            title={t(descriptor.descriptionKey)}
                            aria-label={t(descriptor.descriptionKey)}
                        >
                            {descriptor.code}
                        </span>
                        <span
                            className="min-w-0 flex-1 overflow-hidden typography-ui-label"
                        >
                            <span className="flex min-w-0 items-center gap-2">
                                <FileTypeIcon filePath={file.path} className="h-3.5 w-3.5 flex-shrink-0 align-middle" />
                                <ChangedPathLabel
                                    path={file.path}
                                    from={file.previousPath}
                                    className="typography-ui-label"
                                />
                            </span>
                        </span>
                    </div>
                    <div className="flex shrink-0 items-center justify-self-end gap-2">
                        <ReviewFileMark path={file.path} />
                        {formatDiffTotals(file.insertions, file.deletions)}
                        {hasTouchOnlyPointer ? <span className="hidden items-center gap-2 [@media(hover:none)]:flex">{fileActions}</span> : null}
                    </div>
                    </div>
                    <span
                        ref={setFileActionsElement}
                        className={cn(
                            'absolute inset-y-0 z-10 flex items-center gap-2 transition-opacity [@media(hover:none)]:hidden',
                            END_SLOTS_OFFSET[(reviewSlot ? 1 : 0) + (trailingAction ? 1 : 0)],
                            !actionsPinned && FILE_ACTIONS_REVEAL_CLASS,
                        )}
                    >
                        {actionsArmed || actionsPinned ? <>{fileActions}{reviewInLane ? <span data-row-control="review" className="contents">{reviewButton}</span> : null}</> : null}
                    </span>
                    {reviewSlot && <span data-row-control="review" className="ms-2 flex w-6 shrink-0 items-center">{reviewButton}</span>}
                    {trailingAction ? <span data-row-control="action" className="ms-2 flex w-6 shrink-0 items-center">{trailingAction}</span> : null}
                </div>
                {wholeFileComment.editor}
            </div>
            {wholeFileComment.cards}
            {isExpanded && (
                <div className="relative bg-background overflow-clip">
                    {!isMounted && !diffLoadFailure ? (
                        <div className="h-40 bg-[color-mix(in_srgb,var(--foreground)_3%,transparent)]" />
                    ) : null}
                    {diffLoadFailure?.kind === 'unavailable' && diffLoadFailure.reason === 'nested_repository' ? (
                        <NestedRepositoryChanges
                            directory={toAbsolutePath(directory, file.path)}
                            revision={contentRevision}
                            renderSideBySide={renderSideBySide}
                            wrapLines={wrapLines}
                            hideWhitespace={hideWhitespace}
                            findKeyPrefix={file.path}
                            registerViewerRef={registerViewerRef}
                            onFindWordRequest={onFindWordRequest}
                            findReveal={findReveal}
                        />
                    ) : null}
                    {diffLoadFailure?.kind === 'unavailable' && diffLoadFailure.reason !== 'nested_repository' ? (
                        <div className="flex flex-col items-center gap-2 px-4 py-8 text-sm text-muted-foreground">
                            <div className="typography-ui-label font-semibold text-foreground">
                                {diffLoadFailure.reason === 'untracked_directory'
                                    ? t('diffView.unavailable.untrackedDirectoryTitle')
                                    : t('diffView.unavailable.missingTitle')}
                            </div>
                            <div className="typography-meta text-muted-foreground max-w-[32rem] text-center">
                                {diffLoadFailure.reason === 'untracked_directory'
                                    ? t('diffView.unavailable.untrackedDirectoryDescription')
                                    : t('diffView.unavailable.missingDescription')}
                            </div>
                            {diffLoadFailure.reason === 'path_not_found' ? (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={invalidatePatch}
                                >
                                    {t('diffView.actions.retry')}
                                </Button>
                            ) : null}
                        </div>
                    ) : null}
                    {diffLoadFailure?.kind === 'error' ? (
                        <div className="flex flex-col items-center gap-2 px-4 py-8 text-sm text-muted-foreground">
                            <div className="typography-ui-label font-semibold text-foreground">
                                {t('diffView.state.failedToLoadDiff')}
                            </div>
                            <div className="typography-meta text-muted-foreground max-w-[32rem] text-center">
                                {diffLoadFailure.message}
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => comparisonDiff ? onRetryComparisonDiff?.() : invalidatePatch()}
                            >
                                {t('diffView.actions.retry')}
                            </Button>
                        </div>
                    ) : null}
                    {isMounted && isLoading && !diffData && !diffLoadFailure ? (
                        <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted-foreground">
                            <Icon name="loader-4" className="size-4 animate-spin" />
                            {t('diffView.state.loadingDiff')}
                        </div>
                    ) : null}
                    {isMounted && (diffData || largePatch) && !renderLarge && isLargeDiff ? (
                        <div className="flex flex-col items-center gap-2 px-4 py-8 text-sm text-muted-foreground">
                            <div className="typography-ui-label font-semibold text-foreground">
                                {largePatch?.contextMode === 'full'
                                    ? t('diffView.state.largeFile')
                                    : changedLineCount > LARGE_DIFF_CHANGED_LINES
                                        ? t('diffView.state.largeDiff', { count: changedLineCount })
                                        : t('diffView.state.largeDiffLongLines')}
                            </div>
                            <div className="typography-meta text-muted-foreground">
                                {t('diffView.state.largeDiffDescription')}
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    setForcedLarge({ source: rangeComparisonDiff });
                                    if (comparisonDiff !== rangeComparisonDiff && comparisonDiff?.status === 'large') setApprovedFull(comparisonDiff);
                                }}
                            >
                                {t('diffView.actions.renderAnyway')}
                            </Button>
                        </div>
                    ) : null}
                    {isMounted && renameOnlyDiff ? (
                        <div className="px-4 py-3 typography-meta text-muted-foreground">
                            {t('diffView.change.renamedFrom', { from: file.previousPath ?? '' })}
                        </div>
                    ) : null}
                    {isMounted && diffData && coloredDiff && !renameOnlyDiff && (renderLarge || !isLargeDiff) ? (
                        <>
                            <RestingDiffViewer
                                hidden={!visible && !hasUnsavedComment}
                                filePath={file.path}
                                diff={coloredDiff}
                                commentLabel={commentLabel}
                                commentOrigin={commentOrigin}
                                keptComment={keptComments?.line}
                                staged={staged}
                                renderSideBySide={renderSideBySide}
                                wrapLines={wrapLines}
                                hideWhitespace={hideWhitespace}
                                hunkActions={diffHunkActions}
                                onExpandContextRequest={canLoadFullFile ? setContextExpansion : undefined}
                                pendingContextExpansion={contextExpansion}
                                contextLoading={contextExpansion !== null && diffData.contextMode !== 'full' && !diffLoadFailure}
                                viewerRef={setViewerRef}
                                onFindWordRequest={handleFindWordRequest}
                                onUnsavedCommentChange={setHasUnsavedComment}
                            />
                        </>
                    ) : null}
                </div>
            )}
            {discardConfirm.dialog}
        </div>
    );
});
