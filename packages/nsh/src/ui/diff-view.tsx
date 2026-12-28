import { cleanup, computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { Bounds, JSX, ScrollEvent, ScrollRef, ViewRef } from "nsh";

import type { DiffScope, DiffViewProps as ReactDiffViewProps, FileEntry } from "@/components/views/diffView/types";
import { branchRefLabel } from "@/components/views/git/baseBranch";

import { direction, t } from "../lib/i18n";
import { BranchComparisonSelector } from "./branch-comparison-selector";
import { Button } from "./button";
import { ChangeRequestDiffUnavailable } from "./change-request-diff-unavailable";
import { ChangeScopeSelector } from "./change-scope-selector";
import { ColumnResizeHandle } from "./column-resize-handle";
import { CommitComparisonSelector } from "./commit-comparison-selector";
import { EMPTY_COMPARISON_DIFF, isFindRevealFor } from "./diff-data";
import { FileList, FileTree } from "./diff-file-navigation";
import { DiffFindBar } from "./diff-find-bar";
import { DiffViewToolbar, useDiffToolbarFit } from "./diff-view-toolbar";
import { edgePress } from "./edge-press";
import { GitRepositoryUnreadableState } from "./git-repository-unreadable-state";
import { Icon } from "./icon";
import { MultiFileDiffEntry, type MultiFileDiffEntryProps } from "./multi-file-diff-entry";
import { liveProps, whileShown } from "./live-props";
import { NestedRepoPicker } from "./nested-repo-picker";
import { PullRequestComparisonSelector } from "./pull-request-comparison-selector";
import { ReviewFlowDialog } from "./review-flow-dialog";
import { ReviewSubmitButton } from "./review-submit-button";
import { ScrollableOverlay } from "./scrollable-overlay";
import { STACKED_DIFF_WINDOW_THRESHOLD, StackedDiffWindow, type StackedEntryHandles } from "./stacked-diff-window";
import { Tooltip } from "./tooltip";
import { UnreviewedFilesToggle } from "./unreviewed-files-toggle";

export { MultiFileDiffEntry } from "./multi-file-diff-entry";

type EntryProps = Omit<MultiFileDiffEntryProps, "file" | "testID" | "directory" | "visible" | "wrapLines" | "hideWhitespace" | "isSelected" | "isExpanded" | "isMounted" | "onSelect" | "onExpandedChange">;
type ToolbarProps = Parameters<typeof DiffViewToolbar>[0];

export type DiffViewContentState =
  | { kind: "ready" }
  | { kind: "loading-repository" | "not-git" | "loading-diff" | "resolving-base" | "no-base" | "loading-branch-files" | "loading-turn" }
  | { kind: "git-unreadable"; directory: string; message: string }
  | { kind: "pr-unavailable"; unavailable: Parameters<typeof ChangeRequestDiffUnavailable>[0] }
  | { kind: "pr-picker"; label: string; waiting?: boolean; retry?: () => void }
  | { kind: "commit-empty"; message?: string }
  | { kind: "comparison-error" | "branch-error" | "turn-error"; message: string; retry: () => void };

export type DiffViewProps = ReactDiffViewProps & {
  testID?: string;
  effectiveDirectory?: string | null;
  contentState?: DiffViewContentState;
  unreadableStateProps?: Partial<Parameters<typeof GitRepositoryUnreadableState>[0]>;
  changedFiles?: readonly FileEntry[];
  scopeSelector?: Partial<Parameters<typeof ChangeScopeSelector>[0]>;
  repositoryPicker?: Parameters<typeof NestedRepoPicker>[0] | null;
  branchComparison?: Parameters<typeof BranchComparisonSelector>[0] | null;
  commitComparison?: Parameters<typeof CommitComparisonSelector>[0] | null;
  pullRequestComparison?: Parameters<typeof PullRequestComparisonSelector>[0] | null;
  reviewSubmit?: Parameters<typeof ReviewSubmitButton>[0] | null;
  qualifiedBranchBase?: string | null;
  prRefresh?: { loading: boolean; refresh: () => void };
  toolbar?: Partial<ToolbarProps>;
  isMobile?: boolean;
  isMobileLayout?: boolean;
  wide?: boolean;
  isVSCode?: boolean;
  showReviewAction?: boolean;
  reviewFlow?: Pick<Parameters<typeof ReviewFlowDialog>[0], "onConfirm" | "submitting">;
  showWalkthroughButton?: boolean;
  openWalkthrough?: () => void;
  treeMode?: boolean;
  fileTreeWidth?: number;
  onFileTreeWidthChange?: (width: number) => void;
  treeProps?: Partial<Parameters<typeof FileTree>[0]>;
  selectedFile?: string | null;
  onSelectFile?: (path: string, reveal: boolean) => void;
  expandedFiles?: ReadonlySet<string>;
  mountedFiles?: ReadonlySet<string>;
  pinnedFiles?: ReadonlySet<string>;
  nearFiles?: ReadonlySet<string>;
  onExpand?: (path: string, expanded: boolean) => void;
  onExpandAll?: (expanded: boolean) => void;
  onLiveChange?: (path: string, live: boolean) => void;
  registerPlaceholder?: (path: string, node: ViewRef | null) => void;
  onScrollRef?: (ref: ScrollRef) => void;
  onScroll?: (event: ScrollEvent) => void;
  onViewportHeight?: (height: number) => void;
  onRowLayout?: (path: string, bounds: Bounds | null) => void;
  onRowFocus?: (path: string, focused: boolean) => void;
  onReaderInput?: () => void;
  onRootRef?: (node: ViewRef) => void;
  unreviewedOnly?: boolean;
  onChangeUnreviewedOnly?: (value: boolean) => void;
  reviewedPaths?: ReadonlySet<string>;
  onToggleReviewed?: Parameters<typeof FileTree>[0]["onToggleReviewed"];
  entryProps?: (file: FileEntry) => Partial<EntryProps>;
  find?: Parameters<typeof DiffFindBar>[0] & { isOpen: boolean; open?: () => void };
};

const META = "text-[12.5px] leading-[18px]";
const LABEL = "text-[13.5px] leading-[20px]";
const CENTER = "min-w-0 flex-1 items-center justify-center text-muted-foreground";
const EMPTY_PATHS = new Set<string>();
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

function FitLabel(props: { children: (fit: ReturnType<typeof useDiffToolbarFit>) => JSX.Element }) {
  const fit = useDiffToolbarFit();
  return () => props.children(fit);
}

export function DiffView(props: DiffViewProps = {}) {
  const scopeState = signal<DiffScope>(props.diffScope === null ? props.isVSCode ? "working" : "branch" : props.diffScope ?? "all");
  const unreviewedState = signal(false);
  const unreviewed = () => props.unreviewedOnly ?? unreviewedState();
  const changeUnreviewed = (value: boolean) => {
    unreviewedState.set(value);
    props.onChangeUnreviewedOnly?.(value);
  };
  const expanded = signal<ReadonlySet<string>>(EMPTY_PATHS);
  const selected = signal<string | null>(props.targetFilePath ?? null);
  const sidebarWidth = signal(props.fileTreeWidth ?? 240);
  const contentWidth = signal(0);
  const reviewOpen = signal(false);
  const focused = signal(false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const directory = () => props.effectiveDirectory === undefined ? props.directory ?? null : props.effectiveDirectory;
  const scope = () => scopeState();
  const files = computed(() => props.changedFiles ?? []);
  const reviewed = () => props.reviewedPaths ?? EMPTY_PATHS;
  const openPaths = () => props.expandedFiles ?? expanded();
  const visible = () => unreviewed() ? files().filter((file) => !reviewed().has(file.path)) : [...files()];
  const inTree = computed(() => props.treeMode === true && !props.isMobileLayout);
  const showSidebar = computed(() => props.wide === true && !props.isMobileLayout && !props.hideStackedFileSidebar);
  const displayFile = () => props.selectedFile === undefined
    ? visible().find(({ path }) => path === selected()) ?? visible()[0]
    : visible().find(({ path }) => path === props.selectedFile);
  const comparisonScope = () => scope() === "branch" || scope() === "commit" || scope() === "pr";
  const state = (): DiffViewContentState => props.contentState ?? { kind: "ready" };

  effect(() => {
    if (props.diffScope !== null) scopeState.set(props.diffScope ?? "all");
  });
  effect(() => {
    if (props.targetFilePath) selected.set(props.targetFilePath);
  });
  let releaseFind: (() => void) | undefined;
  effect(() => {
    releaseFind?.();
    releaseFind = focused() && props.visible !== false && props.find?.open
      ? keymap.bind("mod+f", () => props.find?.open?.(), { forFocus: true })
      : undefined;
  });
  cleanup(() => releaseFind?.());

  const resize = (width: number) => {
    const next = Math.min(Math.max(160, contentWidth() / 2), Math.max(160, width));
    sidebarWidth.set(next);
    props.onFileTreeWidthChange?.(next);
  };
  const chooseScope = (next: Exclude<DiffScope, "all">) => {
    scopeState.set(next);
    props.onDiffScopeChange?.(next);
  };
  const activate = (path: string, open: boolean) => {
    const next = new Set(openPaths());
    if (open) next.add(path);
    else next.delete(path);
    expanded.set(next);
    props.onExpand?.(path, open);
  };
  const select = (path: string, reveal: boolean) => {
    selected.set(path);
    if (reveal && !inTree() && !openPaths().has(path)) activate(path, true);
    props.onSelectFile?.(path, reveal);
  };
  const expandAll = () => {
    const open = openPaths().size === 0;
    expanded.set(open ? new Set(files().map(({ path }) => path)) : EMPTY_PATHS);
    props.onExpandAll?.(open);
  };

  const loading = (label: string) => (
    <View testID={id("state")} class={`${CENTER} flex-row gap-2`}>
      <Icon name="loader-4" class="size-4 animate-spin" />
      <Text class="text-[14px]">{label}</Text>
    </View>
  );
  const message = (label: string) => (
    <View testID={id("state")} class={`${CENTER} px-6`}><Text class="text-center text-[14px]">{label}</Text></View>
  );
  const failure = (error: string, retry: () => void, title?: string, turn = false) => (
    <View testID={id("state")} class={`${CENTER} gap-3 p-6`}>
      {title ? <Text class={`${LABEL} font-semibold text-foreground`}>{title}</Text> : null}
      <Text class={`${META} max-w-[32rem] text-center`}>{error}</Text>
      <Button testID={id("retry")} size="sm" variant={turn ? "link" : "outline"} label={t("diffView.actions.retry")} onPress={retry} />
    </View>
  );
  const entry = (file: FileEntry, single: boolean, handles?: StackedEntryHandles) => {
    const effective = untracked(directory);
    if (!effective) return null;
    const input = computed<Partial<EntryProps>>(() => props.entryProps?.(file) ?? {});
    const isExpanded = () => single || openPaths().has(file.path);
    const reveal = () => {
      const found = input().findReveal;
      return props.find?.isOpen && found && isFindRevealFor(file.path, found.key) ? found : null;
    };
    return (
      <MultiFileDiffEntry
        {...liveProps(input)}
        {...handles}
        testID={id(`entry-${file.path}`)}
        file={file}
        directory={directory() ?? effective}
        visible={props.visible !== false && isExpanded()}
        layout={input().layout ?? "inline"}
        wrapLines={props.toolbar?.diffWrapLines ?? false}
        hideWhitespace={props.toolbar?.diffHideWhitespace}
        isSelected={false}
        isExpanded={isExpanded()}
        isMounted={single || (props.mountedFiles?.has(file.path) ?? isExpanded()) || props.pinnedFiles?.has(file.path) === true}
        onSelect={(path: string) => select(path, false)}
        onExpandedChange={activate}
        registerSectionRef={input().registerSectionRef ?? (() => {})}
        findReveal={reveal()}
        showOpenInEditorAction={input().showOpenInEditorAction ?? (props.showOpenInEditorAction && scope() !== "turn" && !props.directory)}
        readOnlyActions={comparisonScope()}
        hunkActionsEnabled={scope() === "all" || scope() === "working" || scope() === "staged"}
        comparisonDiff={comparisonScope() ? input().comparisonDiff ?? EMPTY_COMPARISON_DIFF : undefined}
        isReviewed={reviewed().has(file.path)}
        onToggleReviewed={input().onToggleReviewed ?? props.onToggleReviewed}
      />
    );
  };

  const stack = () => (
    <View class={`min-w-0 min-h-0 h-full flex-1 flex-row ${props.flushContent ? "" : "gap-3 px-3 pb-3 pt-2"}`} onLayout={(event) => contentWidth.set(event.bounds.size.width)}>
      {inTree() ? (
        <View class="relative max-w-[50%] shrink-0" style={{ width: props.fileTreeWidth ?? sidebarWidth() }}>
          <FileTree
            {...props.treeProps}
            testID={id("tree")}
            changedFiles={visible()}
            selectedFile={displayFile()?.path ?? null}
            onSelectFile={(path: string) => select(path, true)}
            reviewedPaths={reviewed()}
            onToggleReviewed={props.onToggleReviewed ?? (() => {})}
          />
          <View {...edgePress} class="absolute inset-y-0 end-0 w-2" onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            const step = event.modifiers.shift ? 40 : 10;
            const delta = (event.key === "ArrowRight" ? step : -step) * (direction() === "rtl" ? -1 : 1);
            resize((props.fileTreeWidth ?? sidebarWidth()) + delta);
          }}>
            <ColumnResizeHandle tabStop testID={id("resize")} label={t("diffView.fileTree.resize")} width={props.fileTreeWidth ?? sidebarWidth()} onResize={resize} onResizeEnd={resize} onReset={() => resize(240)} rtl={direction() === "rtl"} />
          </View>
        </View>
      ) : showSidebar() ? (
        <View testID={id("sidebar")} class="w-72 shrink-0 overflow-hidden rounded-xl border border-oc-edge bg-background/70">
          <View class="flex-row items-center justify-between border-b border-oc-edge-muted px-3 py-1.5">
            <Text class={`${LABEL} font-semibold text-foreground`}>{t("diffView.section.files")}</Text>
            <View class="flex-row items-center gap-1">
              {reviewed().size > 0 ? <Icon name="checkbox-circle" class="size-3.5 text-status-success" /> : null}
              <Text class={`${META} tabular-nums text-muted-foreground`}>{reviewed().size > 0 ? `${reviewed().size}/${files().length}` : String(files().length)}</Text>
            </View>
          </View>
          <FileList testID={id("files")} changedFiles={visible()} selectedFile={null} onSelectFile={(path: string) => select(path, true)} reviewedPaths={reviewed()} />
        </View>
      ) : null}
      <View
        class="relative min-w-0 min-h-0 h-full flex-1"
        onLayout={(event) => props.onViewportHeight?.(event.bounds.size.height)}
        onWheel={() => props.onReaderInput?.()}
        onTouchStartCapture={() => props.onReaderInput?.()}
        onFocusIn={() => props.onReaderInput?.()}
        onKeyDown={(event) => { if (SCROLL_KEYS.has(event.key)) props.onReaderInput?.(); }}
      >
        {findBar}
        <ScrollableOverlay ref={props.onScrollRef} onScroll={props.onScroll} outerClass="min-h-0 h-full" contentClass="pb-16" disableHorizontal>
          {inTree() ? (() => {
            const path = displayFile()?.path;
            const current = path === undefined ? undefined : untracked(displayFile);
            if (!current) return null;
            const shown = whileShown(current, () => visible().find((file) => file.path === current.path));
            return entry(liveProps(shown), true);
          }) : (
            <StackedDiffWindow
              files={visible()}
              windowed={visible().length >= STACKED_DIFF_WINDOW_THRESHOLD}
              expandedFiles={openPaths()}
              pinnedFiles={props.pinnedFiles ?? EMPTY_PATHS}
              nearFiles={props.nearFiles}
              registerPlaceholder={props.registerPlaceholder ?? (() => {})}
              onActivate={activate}
              onLiveChange={props.onLiveChange}
              onRowLayout={props.onRowLayout}
              onRowFocus={props.onRowFocus}
              renderEntry={(file: FileEntry, handles: StackedEntryHandles) => entry(file, false, handles)}
            />
          )}
        </ScrollableOverlay>
      </View>
    </View>
  );

  const findOpen = computed(() => props.find?.isOpen === true);
  const findBar = () => {
    const find = findOpen() ? untracked(() => props.find) : undefined;
    return find ? <DiffFindBar {...liveProps(whileShown(find, () => props.find))} /> : null;
  };
  const isListing = computed(() => Boolean(directory()) && state().kind === "ready" && visible().length > 0);
  const content = () => {
    if (isListing()) return stack();
    if (!directory()) return message(t("diffView.state.selectSessionDirectory"));
    const view = state();
    switch (view.kind) {
      case "git-unreadable": return <GitRepositoryUnreadableState {...props.unreadableStateProps} directory={view.directory} message={view.message} />;
      case "loading-repository": return loading(t("diffView.state.loadingRepositoryStatus"));
      case "not-git": return message(t("diffView.state.notGitRepository"));
      case "pr-unavailable": return <ChangeRequestDiffUnavailable {...view.unavailable} />;
      case "pr-picker": return view.retry ? failure(view.label, view.retry) : (
        <View testID={id("state")} class={`${CENTER} gap-3 p-6`}>
          {!view.waiting ? <Icon name="git-pull-request" class="size-6 text-muted-foreground" /> : null}
          <Text class={`${META} text-center`}>{view.label}</Text>
        </View>
      );
      case "commit-empty": return message(view.message ?? t("commitComparison.noCommits"));
      case "comparison-error": return failure(view.message, view.retry);
      case "loading-diff": return loading(t("diffView.state.loadingDiff"));
      case "resolving-base": return loading(t("diffView.branch.resolvingBase"));
      case "no-base": return (
        <View testID={id("state")} class={`${CENTER} gap-3 px-6`}>
          <Icon name="git-branch" class="size-6 text-muted-foreground" />
          <Text class={`${LABEL} font-semibold text-foreground`}>{t("diffView.branch.noBaseTitle")}</Text>
          <Text class="max-w-sm text-center text-[12px] leading-[17px]">{t("gitView.pr.toast.baseBranchRequired")}</Text>
        </View>
      );
      case "branch-error": return failure(view.message, view.retry, t("diffView.branch.loadError"));
      case "loading-branch-files": return loading(t("diffView.branch.loadingFiles"));
      case "turn-error": return failure(view.message, view.retry, t("diffView.state.failedToLoadDiff"), true);
      case "loading-turn": return loading(t("diffView.state.loadingChanges"));
      case "ready": {
        const base = props.qualifiedBranchBase;
        if (files().length === 0) {
          return message(scope() === "turn" ? t("diffView.state.noLastTurnChanges")
            : scope() === "pr" ? t("walkthrough.blocked.emptyDiff.description")
            : scope() === "commit" ? t("commitComparison.emptyDiff")
            : scope() === "branch" && base ? t("diffView.branch.empty", { base: branchRefLabel(base) })
            : t("diffView.state.cleanWorkingTree"));
        }
        return message(t("diffView.reviewed.allReviewed"));
      }
    }
  };

  const scopeSelector = () => {
    const current = scope();
    return current === "all" ? (
      <View class="shrink-0 rounded-md px-2 py-1">
        <Text class={`${LABEL} font-semibold text-foreground`}>
          {state().kind === "loading-repository" ? t("diffView.state.loadingChanges")
            : files().length === 1 ? t("diffView.summary.changedFilesSingle", { count: 1 })
            : t("diffView.summary.changedFilesPlural", { count: files().length })}
        </Text>
      </View>
    ) : (
      <ChangeScopeSelector
        workingCount={0}
        stagedCount={0}
        turnCount={null}
        branchCount={null}
        commitCount={null}
        prCount={null}
        showBranchOption={false}
        changeRequestTerm="pullRequest"
        {...props.scopeSelector}
        scope={current}
        onScopeChange={chooseScope}
        showCommitOption={!props.isVSCode}
      />
    );
  };

  const offersReview = computed(() => files().length > 0 && props.showReviewAction === true);
  const offersWalkthrough = computed(() => files().length > 0 && props.showWalkthroughButton === true);
  const toolbar = () => (
    <DiffViewToolbar
      {...props.toolbar}
      hasFiles={files().length > 0}
      isMobileLayout={props.isMobileLayout ?? false}
      diffFileListMode={props.toolbar?.diffFileListMode ?? (inTree() ? "tree" : "flat")}
      setDiffFileListMode={props.toolbar?.setDiffFileListMode ?? (() => {})}
      diffWrapLines={props.toolbar?.diffWrapLines ?? false}
      setDiffWrapLines={props.toolbar?.setDiffWrapLines ?? (() => {})}
      diffWrapLinesStore={props.toolbar?.diffWrapLinesStore ?? false}
      diffHideWhitespace={props.toolbar?.diffHideWhitespace ?? false}
      setDiffHideWhitespace={props.toolbar?.setDiffHideWhitespace ?? (() => {})}
      currentLayoutForAllFiles={props.toolbar?.currentLayoutForAllFiles ?? "inline"}
      handleHeaderLayoutChange={props.toolbar?.handleHeaderLayoutChange ?? (() => {})}
      showWalkthroughButton={props.showWalkthroughButton === true && files().length > 0}
      openWalkthrough={props.openWalkthrough ?? (() => {})}
    >
      <If when={props.repositoryPicker}>{(picker) => <NestedRepoPicker {...liveProps(picker)} />}</If>
      {!props.isMobile && !props.directory ? scopeSelector() : null}
      <If when={scope() === "branch" ? props.branchComparison : undefined}>{(comparison) => <BranchComparisonSelector {...liveProps(comparison)} />}</If>
      <If when={scope() === "commit" ? props.commitComparison : undefined}>{(comparison) => <CommitComparisonSelector {...liveProps(comparison)} />}</If>
      <If when={scope() === "pr" ? props.pullRequestComparison : undefined}>{(comparison) => <PullRequestComparisonSelector {...liveProps(comparison)} />}</If>
      {scope() === "pr" && props.prRefresh ? (
        <Tooltip side="bottom" sideOffset={6} content={t("session.githubIssuePicker.actions.refresh")}>
          <Button testID={id("refresh")} variant="ghost" size="sm" disabled={props.prRefresh.loading} accessibilityLabel={t("session.githubIssuePicker.actions.refresh")} onPress={props.prRefresh.refresh}>
            <Icon name="refresh" class="size-4" />
          </Button>
        </Tooltip>
      ) : null}
      {files().length > 0 ? <UnreviewedFilesToggle testID={id("unreviewed")} compact enabled={unreviewed()} onChange={changeUnreviewed} /> : null}
      {visible().length > 0 ? <FitLabel>{(fit) => (
        <Tooltip side="bottom" sideOffset={6} triggerClass="ms-auto shrink-0" content={openPaths().size > 0 ? t("contextTooltips.diff.collapseAll") : t("contextTooltips.diff.expandAll")}>
          <Button testID={id("expand-all")} variant="ghost" size="sm" class="h-7 gap-1 px-1.5 text-muted-foreground hover:text-foreground" onPress={expandAll}>
            <Icon name="expand-up-down" class="size-4" />
            {fit().compact ? null : <Text class={LABEL}>{openPaths().size > 0 ? t("diffView.actions.collapseAll") : t("diffView.actions.expandAll")}</Text>}
          </Button>
        </Tooltip>
      )}</FitLabel> : null}
      <If when={props.reviewSubmit}>{(submit) => <ReviewSubmitButton {...liveProps(submit)} />}</If>
      {offersReview() ? <FitLabel>{(fit) => (
        <Tooltip side="bottom" sideOffset={6} content={t("contextTooltips.diff.review")}>
          <Button testID={id("review")} size="sm" variant="outline" disabled={props.reviewFlow?.submitting}
            class={`h-7 gap-1.5 ${fit().compact ? "px-1.5" : "px-2"}`}
            accessibilityLabel={t("diffView.actions.reviewAria")} onPress={() => reviewOpen.set(true)}>
            <Icon name={props.reviewFlow?.submitting ? "loader-4" : "search-eye"} class={props.reviewFlow?.submitting ? "size-4 animate-spin" : "size-4 text-primary-text"} />
            {fit().compact ? null : <Text class={LABEL}>{t("chat.work.reviewHint.aiReview")}</Text>}
          </Button>
        </Tooltip>
      )}</FitLabel> : null}
      {offersWalkthrough() ? <FitLabel>{(fit) => fit().walkthroughInMenu ? null : (
        <Tooltip side="bottom" sideOffset={6} content={t("contextTooltips.diff.walkthrough")}>
          <Button testID={id("walkthrough")} size="sm" variant="outline" class={`h-7 gap-1.5 ${fit().compactWalkthrough ? "px-1.5" : "px-2"}`}
            accessibilityLabel={t("walkthrough.action.open")} onPress={props.openWalkthrough}>
            <Icon name="route" class="size-4" />
            {fit().compactWalkthrough ? null : <Text class={LABEL}>{t("walkthrough.action.open")}</Text>}
          </Button>
        </Tooltip>
      )}</FitLabel> : null}
    </DiffViewToolbar>
  );

  return (
    <View testID={props.testID} ref={(node) => props.onRootRef?.(node)} focusable={Boolean(props.onRootRef)} class="h-full min-h-0 overflow-hidden bg-background" onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
      {toolbar()}
      <ReviewFlowDialog
        open={reviewOpen()}
        onOpenChange={reviewOpen.set}
        projectDirectory={directory()}
        submitting={props.reviewFlow?.submitting}
        onConfirm={props.reviewFlow?.onConfirm ?? (() => {})}
      />
      {content()}
    </View>
  );
}
