import { batch, cleanup, computed, effect, inputModality, platform, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { DiffViewMode } from "@/components/chat/message/types";
import type { ContextExpansionRequest, DiffFindWordRequest, DiffHunkActions, PierreDiffViewerHandle } from "@/components/views/PierreDiffViewer";
import { DEFAULT_CONTEXT_DIFF_LINES, FULL_CONTEXT_DIFF_LINES, LARGE_DIFF_CHANGED_LINES } from "@/components/views/diffView/diffContextLines";
import { keepSameDiff } from "@/components/views/diffView/diffData";
import type { ComparisonDiffResult, DiffContextMode, DiffData, DiffFindReveal, DiffLoadFailure, FileEntry } from "@/components/views/diffView/types";
import type { HunkBusyState, HunkDiffAction } from "@/components/views/git/HunkActions";
import { describeChange, isConflictedStatusFile } from "@/components/views/git/changeStatus";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { hasFileVersionsDiff } from "@/lib/toolHelpers";
import { useUIStore } from "@/stores/useUIStore";

import { fileDiffRevision } from "../lib/file-diff-revision";
import { t, template } from "../lib/i18n";
import { select } from "../state/bind";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { ChangedPathLabel } from "./changed-path-label";
import { useConfirmDialog } from "./confirm-dialog";
import { comparisonResultDiffData, formatDiffTotals, toAbsolutePath } from "./diff-data";
import { DiffViewToggle } from "./diff-view-toggle";
import { unlessHeldByMenu } from "./dropdown-menu/menu-held-area";
import { FileReviewedButton } from "./file-reviewed-button";
import { FOCUS_FILL } from "./focus";
import { FileTypeIcon } from "./file-type-icon";
import { HunkActions } from "./hunk-actions";
import { Icon } from "./icon";
import { InlineDiffViewer } from "./inline-diff-viewer";
import { whileShown } from "./live-props";
import { NestedRepositoryChanges } from "./nested-repository-changes";
import type { NestedRepositoryChangesProps } from "./nested-repository-changes";
import { ReviewFileMark } from "./review-file-mark";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";
import { useWholeFileComment } from "./use-whole-file-comment";
import { WholeFileCommentButton } from "./whole-file-comment-button";

type LocalDiffRequest = {
  directory: string;
  file: FileEntry;
  staged: boolean;
  contextMode: DiffContextMode;
  contextLines: number;
  hunkEligible: boolean;
  contentRevision: number;
  knownPatch: CanonicalHunks["source"] | null;
};
type CanonicalHunks = {
  source: { patch: string; submodule?: DiffData["submodule"] };
  anchors: DiffHunkActions["anchors"];
  patchAt: (index: number) => string | null;
};
type NativeHunkActions = Omit<DiffHunkActions, "render"> & { render: (index: number, revealed: boolean) => JSX.Element };
type LocalDiffResult = { data: DiffData; hunks?: CanonicalHunks } | { failure: DiffLoadFailure };
type HunkRequest = { directory: string; path: string; patch: string; action: HunkDiffAction };
type WholeFileComment = { isOpen: boolean; toggle: () => void; editor?: JSX.Element; cards?: JSX.Element };

export type MultiFileDiffEntryProps = {
  visible?: boolean;
  directory: string;
  file: FileEntry;
  layout: "inline" | "side-by-side";
  wrapLines: boolean;
  hideWhitespace?: boolean;
  isSelected: boolean;
  isExpanded: boolean;
  isMounted: boolean;
  onSelect: (path: string) => void;
  onExpandedChange: (path: string, expanded: boolean) => void;
  retentionRef?: (keepMounted: boolean) => void;
  headerRef?: (node: ViewRef | null) => void;
  registerSectionRef: (path: string, node: ViewRef | null) => void;
  showOpenInEditorAction?: boolean;
  isOpeningInEditor?: boolean;
  onOpenInEditor?: (filePath: string, diffData: DiffData | null) => void;
  staged?: boolean;
  loadFullFiles?: boolean;
  initialDiffData?: DiffData | null;
  comparisonDiff?: ComparisonDiffResult;
  commentOrigin?: DiffCommentOrigin;
  commentLabel?: string;
  onRetryComparisonDiff?: () => void;
  loadFullComparisonDiff?: (filePath: string) => Promise<ComparisonDiffResult>;
  fullContext?: boolean;
  readOnlyActions?: boolean;
  hunkActionsEnabled?: boolean;
  onHunkAction?: (path: string, action: HunkDiffAction) => void;
  contentRevision?: number;
  registerViewerRef?: (path: string, handle: PierreDiffViewerHandle | null) => void;
  onFindWordRequest?: (path: string, request: DiffFindWordRequest) => void;
  onFullContextChange?: (path: string, full: boolean) => void;
  findReveal?: DiffFindReveal | null;
  trailingAction?: JSX.Element;
  extraFileActions?: JSX.Element;
  singleFile?: boolean;
  isReviewed?: boolean;
  onToggleReviewed?: (path: string, diffData: DiffData | null) => void;
  wholeFileComment?: WholeFileComment;
  hasTouchOnlyPointer?: boolean;
  suspendHiddenViewer?: boolean;
  zoneClosing?: boolean;
  reviewShortcut?: string;
  cachedDiff?: DiffData | null;
  readLocalDiff?: (request: LocalDiffRequest, signal: AbortSignal) => Promise<LocalDiffResult>;
  applyHunk?: (request: HunkRequest) => Promise<void>;
  nestedRepository?: Pick<NestedRepositoryChangesProps, "git" | "runtimeKey" | "unavailableReason" | "addProject" | "openNewSessionDraft">;
  onLayoutChange?: (path: string, layout: "inline" | "side-by-side") => void;
  testID?: string;
  headerTestID?: string;
};

const REQUEST_TIMEOUT = 15000;
const part = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;
const errorMessage = (error: Error | string) => error instanceof Error ? error.message : String(error);

function Notice(props: { title: string; message: string; action?: string; onAction?: () => void; testID?: string; actionID?: string }) {
  return (
    <View testID={props.testID} class="items-center gap-2 px-4 py-8">
      <Text class="text-center text-[13.5px] leading-[20px] font-semibold text-foreground">{props.title}</Text>
      <Text class="max-w-[32rem] text-center text-[12.5px] leading-[18px] text-muted-foreground">{props.message}</Text>
      {props.action ? (
        <View testID={props.actionID} role="button" accessibilityLabel={props.action} onPress={props.onAction}>
          <Text class="text-[13.5px] leading-[20px] text-primary hover:underline">{props.action}</Text>
        </View>
      ) : null}
    </View>
  );
}

type ReadState = {
  side: string;
  version: string;
  mode: DiffContextMode;
  data: DiffData;
  hunks?: CanonicalHunks;
};

export function MultiFileDiffEntry(props: MultiFileDiffEntryProps) {
  const context = signal<{ request: ContextExpansionRequest; side: string } | null>(null);
  const forcedLarge = signal<{ source?: ComparisonDiffResult } | null>(null);
  const fullRead = signal<{ source: ComparisonDiffResult; result: ComparisonDiffResult } | null>(null);
  const approvedFull = signal<ComparisonDiffResult | null>(null);
  const unsavedComment = signal(false);
  const localRead = signal<ReadState | null>(null);
  const localFailure = signal<{ scope: string; failure: DiffLoadFailure } | null>(null);
  const fetching = signal(false);
  const retryNonce = signal(0);
  const hunkBusy = signal<HunkBusyState>(null);
  const actionsArmed = signal(false);
  const discard = useConfirmDialog({ cancel: t("settings.common.actions.cancel") }, part(props.testID, "discard"));
  const ownFileComment = useWholeFileComment({
    get fileLabel() { return props.commentLabel ?? props.file.path; },
    get origin() { return props.commentOrigin; },
    testID: part(props.testID, "file-comment"),
  });
  const wholeFileComment = (): WholeFileComment => props.wholeFileComment ?? ownFileComment;
  let mutating = false;
  let confirming = false;
  let sectionNode: ViewRef | null = null;
  let headerNode: ViewRef | null = null;
  const viewerNode = signal<PierreDiffViewerHandle | null>(null);

  const visible = () => props.visible !== false;
  const staged = () => props.staged === true;
  const rangeDiff = computed(() => props.comparisonDiff);
  const loadsFullRange = computed(() => props.loadFullComparisonDiff !== undefined);
  const hunkEligible = computed(() => Boolean(props.hunkActionsEnabled && !props.readOnlyActions && !props.initialDiffData && !rangeDiff() && !hasFileVersionsDiff(props.file.path)
    && !isConflictedStatusFile(props.file)));
  const side = computed(() => JSON.stringify([getRuntimeKey(), props.directory, props.file.path, staged()]));
  const version = computed(() => JSON.stringify([fileDiffRevision(props.file, props.contentRevision ?? 0), retryNonce()]));
  const cacheVersion = version();
  const pendingContext = () => {
    const held = context();
    return held?.side === side() ? held.request : null;
  };
  const requestContext = (request: ContextExpansionRequest) => {
    context.set({ request, side: side() });
  };
  const expandsContext = computed(() => props.fullContext === true || pendingContext() !== null);
  const mode = (): DiffContextMode => props.loadFullFiles || expandsContext() ? "full" : "patch";
  const scope = () => JSON.stringify([side(), version(), mode()]);
  const comparison = () => {
    const full = fullRead();
    return full && full.source === props.comparisonDiff ? full.result : props.comparisonDiff;
  };
  const waitingForFullApproval = () => {
    const current = comparison();
    return current?.status === "large" && current !== props.comparisonDiff && current !== approvedFull();
  };
  const rangeApproved = () => forcedLarge() !== null && forcedLarge()?.source === props.comparisonDiff;
  const renderLarge = () => comparison() !== props.comparisonDiff && comparison()?.status === "large"
    ? !waitingForFullApproval() : rangeApproved();
  const shownLocal = () => {
    const result = localRead();
    return result?.side === side() ? result : null;
  };
  const availableHunks = () => {
    const result = shownLocal();
    return hunkEligible() && result?.version === version() ? result.hunks : undefined;
  };
  const data = computed<DiffData | null>(() => {
    const current = comparison();
    if (current) {
      if (current.status === "large" && !renderLarge()) return null;
      return comparisonResultDiffData(props.file.path, current);
    }
    return props.initialDiffData ?? shownLocal()?.data ?? (staged() ? null : props.cachedDiff ?? null);
  });
  const failure = (): DiffLoadFailure | null => {
    const current = comparison();
    if (current) return current.status === "error" ? { kind: "error", message: current.message } : null;
    const local = localFailure();
    return local?.scope === scope() ? local.failure : null;
  };
  const loading = () => comparison() ? comparison()?.status === "loading" : fetching();
  const canLoadFull = () => Boolean(props.directory) && !props.initialDiffData && (!props.comparisonDiff || Boolean(props.loadFullComparisonDiff));

  effect(() => {
    if (props.findReveal?.key === props.file.path) forcedLarge.set({ source: props.comparisonDiff });
  });
  effect(() => {
    const forced = forcedLarge();
    const source = props.comparisonDiff;
    if (forced?.source?.status === "loading" && source && source.status !== "loading") forcedLarge.set({ source });
  });
  effect(() => {
    const source = rangeDiff();
    const load = loadsFullRange() ? untracked(() => props.loadFullComparisonDiff) : undefined;
    if (!expandsContext() || !source || !load || fullRead()?.source === source) return;
    if (source.status !== "ready" && !(source.status === "large" && rangeApproved())) return;
    let live = true;
    const path = untracked(() => props.file.path);
    const runtimeKey = getRuntimeKey();
    void load(path).then((result) => {
      if (!live || runtimeKey !== getRuntimeKey()) return;
      if (result.status === "error") {
        toast.error(result.message);
        context.set(null);
      } else {
        fullRead.set({ source, result });
      }
    }, (error: Error) => {
      if (!live || runtimeKey !== getRuntimeKey()) return;
      toast.error(errorMessage(error));
      context.set(null);
    });
    return () => { live = false; };
  });
  const fullPath = computed(() => {
    const current = comparison();
    const showsFull = current !== rangeDiff() && current?.status !== "loading" && !waitingForFullApproval();
    const readsFull = props.loadFullFiles || (rangeDiff() ? showsFull && expandsContext() : expandsContext());
    return readsFull && props.onFullContextChange ? props.file.path : null;
  });
  effect(() => {
    const path = fullPath();
    if (path === null) return;
    untracked(() => props.onFullContextChange?.(path, true));
    return () => untracked(() => props.onFullContextChange?.(path, false));
  });

  const wantedRead = computed(() => {
    const desired = mode();
    const local = shownLocal();
    const eligible = hunkEligible();
    const initialCacheMatches = !local && !staged() && props.cachedDiff?.contextMode === desired && version() === cacheVersion;
    const alreadyRead = local?.version === version() && local.mode === desired;
    if (!visible() || !props.isExpanded || !props.isMounted || !props.directory || props.initialDiffData || rangeDiff()
      || localFailure()?.scope === scope() || alreadyRead || (initialCacheMatches && !eligible)) return null;
    return JSON.stringify([scope(), eligible]);
  });
  const readWanted = () => {
    const read = props.readLocalDiff;
    const file = props.file;
    const directory = props.directory;
    const desired = mode();
    const requestScope = scope();
    const requestSide = side();
    const requestVersion = version();
    const eligible = hunkEligible();
    if (!read || !directory) {
      fetching.set(false);
      localFailure.set({ scope: requestScope, failure: { kind: "error", message: t("diffView.unavailable.missingTitle") } });
      return;
    }
    const controller = new AbortController();
    const runtimeKey = getRuntimeKey();
    const live = () => !controller.signal.aborted && runtimeKey === getRuntimeKey();
    fetching.set(true);
    const timeout = setTimeout(() => {
      if (!live()) return;
      controller.abort();
      fetching.set(false);
      localFailure.set({ scope: requestScope, failure: { kind: "error", message: `Timed out after ${REQUEST_TIMEOUT}ms` } });
    }, REQUEST_TIMEOUT);
    void read({
      directory, file, staged: staged(), contextMode: desired, hunkEligible: eligible,
      contextLines: desired === "full" ? FULL_CONTEXT_DIFF_LINES : DEFAULT_CONTEXT_DIFF_LINES,
      contentRevision: props.contentRevision ?? 0, knownPatch: untracked(availableHunks)?.source ?? null,
    }, controller.signal).then((result) => {
      if (!live()) return;
      if ("failure" in result) localFailure.set({ scope: requestScope, failure: result.failure });
      else {
        const shown = untracked(shownLocal)?.data ?? null;
        localRead.set({ side: requestSide, version: requestVersion, mode: desired, data: keepSameDiff(shown, result.data), hunks: result.hunks });
      }
      fetching.set(false);
    }, (error: Error) => {
      if (!live()) return;
      fetching.set(false);
      localFailure.set({ scope: requestScope, failure: { kind: "error", message: errorMessage(error) } });
    }).finally(() => clearTimeout(timeout));
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  };
  effect(() => {
    if (wantedRead() !== null) return untracked(readWanted);
    fetching.set(false);
  });

  const keepsMounted = computed(() => Boolean(wholeFileComment().isOpen || props.isOpeningInEditor || wholeFileComment().cards
    || unsavedComment() || (pendingContext() && data()?.contextMode !== "full") || hunkBusy()));
  effect(() => {
    const keep = keepsMounted();
    untracked(() => props.retentionRef?.(keep));
  });
  effect(() => {
    const path = props.file.path;
    return () => {
      if (sectionNode) props.registerSectionRef(path, null);
      if (headerNode) props.headerRef?.(null);
    };
  });
  effect(() => {
    const handle = viewerNode();
    const register = props.registerViewerRef;
    const path = props.file.path;
    if (!handle || !register) return;
    untracked(() => register(path, handle));
    return () => untracked(() => register(path, null));
  });

  const invalidate = () => batch(() => {
    localFailure.set(null);
    localRead.set(null);
    retryNonce.set(retryNonce() + 1);
  });
  const applyHunk = async (index: number, action: HunkDiffAction) => {
    const path = props.file.path;
    const directory = props.directory;
    const requestScope = scope();
    if (!directory || !hunkEligible() || loading() || failure() || mutating || confirming) return;
    if ((staged() && action !== "unstage") || (!staged() && action === "unstage")) return;
    const patch = availableHunks()?.patchAt(index);
    if (!patch) {
      toast.error(t("diffView.hunk.unavailable"));
      return;
    }
    if (action === "discard") {
      confirming = true;
      const approved = await discard.confirm({
        title: t("diffView.hunk.discardDialogTitle"), message: t("diffView.hunk.discardDescription", { path }),
        action: t("diffView.hunk.discard"), destructive: true,
      });
      confirming = false;
      if (!approved || requestScope !== scope() || mutating || loading() || failure() || !hunkEligible()) return;
    }
    const apply = props.applyHunk;
    const runtimeKey = getRuntimeKey();
    mutating = true;
    props.onHunkAction?.(path, action);
    hunkBusy.set({ index, action });
    try {
      if (!apply) {
        toast.error(t("diffView.hunk.unsupported"));
        return;
      }
      await apply({ directory, path, patch, action });
      if (runtimeKey === getRuntimeKey() && requestScope === scope()) invalidate();
    } catch (error) {
      if (runtimeKey !== getRuntimeKey() || requestScope !== scope()) return;
      invalidate();
      toast.error(error instanceof Error && error.message ? error.message : t("diffView.hunk.unavailable"));
    } finally {
      mutating = false;
      hunkBusy.set(null);
    }
  };
  const hunkActions = (): NativeHunkActions | undefined => {
    const hunks = hunkEligible() ? shownLocal()?.hunks : undefined;
    if (!hunks?.anchors.length) return undefined;
    return {
      anchors: hunks.anchors,
      render: (index, revealed) => <HunkActions testID={part(props.testID, `hunk-${index}`)} actionOffset={0} index={index} revealed={revealed} staged={staged()} busyHunk={hunkBusy()} disabled={loading() || !availableHunks() || Boolean(failure())} onAction={applyHunk} />,
    };
  };
  const setLayout = (layout: DiffViewMode) => {
    const writeLayout = props.onLayoutChange ?? useUIStore.getState().setDiffFileLayout;
    writeLayout(props.file.path, layout === "side-by-side" ? "side-by-side" : "inline");
  };
  const armActions = () => actionsArmed.set(true);
  let refocusTimer: ReturnType<typeof setTimeout> | undefined;
  const stopRefocus = () => {
    clearTimeout(refocusTimer);
    refocusTimer = undefined;
  };
  cleanup(stopRefocus);
  const toggleExpanded = () => {
    stopRefocus();
    if (platform.os === "web" && inputModality() === "keyboard") refocusTimer = setTimeout(stopRefocus, 250);
    props.onExpandedChange(props.file.path, !props.isExpanded);
    props.onSelect(props.file.path);
  };
  const keepHeaderFocus = () => {
    if (refocusTimer === undefined) return;
    stopRefocus();
    headerNode?.focus();
  };
  const actionsPinned = computed(() => Boolean(wholeFileComment().isOpen || props.isOpeningInEditor));
  const touchOnly = () => props.hasTouchOnlyPointer ?? (platform.idiom === "phone" || platform.idiom === "pad");
  const hoverActions = computed(() => !touchOnly() && (actionsArmed() || actionsPinned()));
  const reviewAtEnd = computed(() => Boolean(props.onToggleReviewed && (props.isReviewed || touchOnly())));
  const reviewShortcut = select(useUIStore, (state) => props.onToggleReviewed
    ? getEffectiveShortcutCombo("diff_review_next_file", state.shortcutOverrides)
    : undefined);
  const shortcut = () => {
    const combo = reviewShortcut();
    return props.reviewShortcut ?? (combo ? formatShortcutForDisplay(combo, "") : undefined);
  };
  const review = () => props.onToggleReviewed
    ? <FileReviewedButton testID={part(props.testID, "review")} reviewed={props.isReviewed ?? false} onToggle={() => props.onToggleReviewed?.(props.file.path, data())} compact shortcut={shortcut()} />
    : null;
  const fileActions = () => (
    <>
      {props.showOpenInEditorAction && props.onOpenInEditor ? <ToolbarTooltipButton id={part(props.testID, "editor") ?? "editor"} icon={props.isOpeningInEditor ? "loader-4" : "edit"} label={t("diffView.actions.openFileInEditorAtChange")} iconClass={props.isOpeningInEditor ? "animate-spin" : undefined} disabled={props.isOpeningInEditor} onSelect={() => props.onOpenInEditor?.(props.file.path, data())} /> : null}
      <WholeFileCommentButton testID={part(props.testID, "comment")} active={wholeFileComment().isOpen} onClick={() => wholeFileComment().toggle()} />
      {props.singleFile ? <DiffViewToggle testID={part(props.testID, "layout")} mode={props.layout === "side-by-side" ? "side-by-side" : "unified"} onModeChange={setLayout} /> : null}
      {props.extraFileActions}
      {!reviewAtEnd() ? review() : null}
    </>
  );

  const largeRead = computed(() => {
    const current = comparison();
    return current?.status === "large" ? current : null;
  });
  const changedLines = () => largeRead()?.changedLines ?? props.file.insertions + props.file.deletions;
  const isLarge = computed(() => largeRead() !== null || changedLines() > LARGE_DIFF_CHANGED_LINES);
  const renameOnly = computed(() => {
    const diff = data();
    return Boolean(diff && props.file.previousPath && !diff.isBinary && !diff.submodule && diff.fileDiff?.hunks.length === 0);
  });
  const opened = computed(() => props.isExpanded);
  const viewed = computed(() => props.isMounted && !renameOnly() && (renderLarge() || !isLarge()) ? data() : null);
  const hasViewed = computed(() => viewed() !== null);
  const notice = () => {
    const problem = failure();
    const diff = data();
    const large = largeRead();
    if (problem?.kind === "error") return <Notice testID={part(props.testID, "error")} title={t("diffView.state.failedToLoadDiff")} message={problem.message} action={t("diffView.actions.retry")} actionID={part(props.testID, "retry")} onAction={() => comparison() ? props.onRetryComparisonDiff?.() : invalidate()} />;
    if (problem?.kind === "unavailable") {
      if (problem.reason === "nested_repository") return <NestedRepositoryChanges directory={toAbsolutePath(props.directory, props.file.path)} revision={props.contentRevision ?? 0} renderSideBySide={props.layout === "side-by-side"} wrapLines={props.wrapLines} hideWhitespace={props.hideWhitespace ?? false} findKeyPrefix={props.file.path} registerViewerRef={props.registerViewerRef} onFindWordRequest={props.onFindWordRequest} findReveal={props.findReveal}
        git={props.nestedRepository?.git} runtimeKey={props.nestedRepository?.runtimeKey} unavailableReason={props.nestedRepository?.unavailableReason} addProject={props.nestedRepository?.addProject} openNewSessionDraft={props.nestedRepository?.openNewSessionDraft} />;
      const untracked = problem.reason === "untracked_directory";
      return <Notice testID={part(props.testID, "unavailable")} title={untracked ? t("diffView.unavailable.untrackedDirectoryTitle") : t("diffView.unavailable.missingTitle")} message={untracked ? t("diffView.unavailable.untrackedDirectoryDescription") : t("diffView.unavailable.missingDescription")} action={problem.reason === "path_not_found" ? t("diffView.actions.retry") : undefined} actionID={part(props.testID, "retry")} onAction={invalidate} />;
    }
    if (!props.isMounted) return <View testID={part(props.testID, "placeholder")} class="h-40 border border-edge-muted bg-background/40" />;
    if (loading() && !diff) return <View testID={part(props.testID, "loading")} class="flex-row items-center justify-center gap-2 px-4 py-8 text-sm leading-5 text-muted-foreground"><Icon name="loader-4" class="size-4 animate-spin" /><Text>{t("diffView.state.loadingDiff")}</Text></View>;
    const approve = () => {
      forcedLarge.set({ source: props.comparisonDiff });
      if (large && large !== props.comparisonDiff) approvedFull.set(large);
    };
    if ((diff || large) && isLarge() && !renderLarge()) return <Notice testID={part(props.testID, "large")} title={large?.contextMode === "full" ? t("diffView.state.largeFile") : changedLines() > LARGE_DIFF_CHANGED_LINES ? t("diffView.state.largeDiff", { count: changedLines() }) : t("diffView.state.largeDiffLongLines")} message={t("diffView.state.largeDiffDescription")} action={t("diffView.actions.renderAnyway")} actionID={part(props.testID, "render-anyway")} onAction={approve} />;
    if (renameOnly()) return <Text testID={part(props.testID, "rename")} class="px-4 py-3 text-[12.5px] leading-[18px] text-muted-foreground">{t("diffView.change.renamedFrom", { from: props.file.previousPath ?? "" })}</Text>;
    return null;
  };
  const body = () => {
    const initial = hasViewed() ? untracked(viewed) : null;
    if (!initial) return null;
    const diff = whileShown(initial, viewed);
    return (
      <View testID={part(props.testID, "viewer")}>
        <InlineDiffViewer filePath={props.file.path} diff={diff()} commentLabel={props.commentLabel} commentOrigin={props.commentOrigin}
          staged={staged()} renderSideBySide={props.layout === "side-by-side"} wrapLines={props.wrapLines} hideWhitespace={props.hideWhitespace ?? false}
          suspended={props.suspendHiddenViewer ? !visible() && !props.zoneClosing && !unsavedComment() : undefined}
          hunkActions={hunkActions()} onExpandContextRequest={canLoadFull() ? requestContext : undefined}
          pendingContextExpansion={pendingContext()} contextLoading={pendingContext() !== null && diff().contextMode !== "full" && failure() === null}
          viewerRef={viewerNode.set}
          onFindWordRequest={(request: DiffFindWordRequest) => props.onFindWordRequest?.(props.file.path, request)}
          onUnsavedCommentChange={unsavedComment.set} />
      </View>
    );
  };

  return (
    <View testID={props.testID} class="flex-col" ref={(node) => { sectionNode = node; props.registerSectionRef(props.file.path, node); }}>
      <View class={props.isExpanded ? "sticky top-0 z-30 bg-surface-elevated/80 backdrop-blur-[12px]" : "relative"}>
        <View
          testID={props.headerTestID ?? part(props.testID, "header")}
          ref={(node) => { headerNode = node; props.headerRef?.(node); }}
          role="button"
          accessibilityState={{ expanded: props.isExpanded }}
          onPress={toggleExpanded}
          onBlur={keepHeaderFocus}
          onKeyDown={({ key }) => {
            if (key === "Tab") stopRefocus();
          }}
          onMouseEnter={armActions}
          onMouseMove={actionsArmed() ? undefined : armActions}
          onFocusIn={armActions}
          class={`group relative min-h-8 w-full min-w-0 flex-row items-center gap-2 overflow-hidden px-3 py-1 text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground ${FOCUS_FILL} ${props.isSelected ? "bg-interactive-selection/35" : ""}`}
        >
          {!props.singleFile ? <View class="size-5 items-center justify-center opacity-70 group-hover:opacity-100"><Icon name={props.isExpanded ? "arrow-down-s" : "arrow-right-s"} /></View> : null}
          <Text testID={part(props.testID, "status")} class={`w-4 text-center text-[12px] leading-none max-[1025px]:pointer-coarse:text-[16px] font-semibold uppercase text-[color:${describeChange(props.file).color}]`}
            accessibilityLabel={template(describeChange(props.file).descriptionKey)}
            tooltip={<TooltipContent><Text>{template(describeChange(props.file).descriptionKey)}</Text></TooltipContent>}>{describeChange(props.file).code}</Text>
          <View class="min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden">
            <FileTypeIcon filePath={props.file.path} class="size-3.5 shrink-0" />
            <ChangedPathLabel path={props.file.path} from={props.file.previousPath} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" />
          </View>
          <View class="shrink-0 flex-row items-center gap-2">
            <ReviewFileMark path={props.file.path} />
            {formatDiffTotals(props.file.insertions, props.file.deletions)}
            {touchOnly() ? fileActions() : null}
          </View>
          {hoverActions() ? (
            <View class={`absolute inset-y-0 flex-row items-center gap-2 transition-opacity bg-background ps-1 ${reviewAtEnd() && props.trailingAction ? "end-19" : reviewAtEnd() || props.trailingAction ? "end-11" : "end-0 pe-3"} ${actionsPinned() ? "" : `pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 has-focus-visible:opacity-100 ${unlessHeldByMenu("group-hover:pointer-events-auto group-focus-visible:pointer-events-auto has-focus-visible:pointer-events-auto")}`}`}>
              {props.isExpanded ? <View class="absolute inset-0 bg-surface-elevated/80" accessibilityElementsHidden /> : null}
              <View class="absolute inset-0 bg-interactive-hover/50 opacity-0 group-hover:opacity-100" accessibilityElementsHidden />
              <View class="absolute inset-0 bg-interactive-hover opacity-0 group-focus-visible:opacity-100" accessibilityElementsHidden />
              {fileActions()}
            </View>
          ) : null}
          {reviewAtEnd() ? <View class="w-6 shrink-0">{review()}</View> : null}
          {props.trailingAction ? <View class="w-6 shrink-0">{props.trailingAction}</View> : null}
        </View>
        {wholeFileComment().editor}
      </View>
      {wholeFileComment().cards}
      {opened() ? <View class="relative overflow-hidden bg-background">{notice}{body}</View> : null}
      {discard.dialog}
    </View>
  );
}
