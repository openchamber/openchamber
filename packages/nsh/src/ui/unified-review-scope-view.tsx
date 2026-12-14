import { effect, keymap, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import type { ComponentProps } from "react";
import type { UnifiedReviewScopeView as ReactUnifiedReviewScopeView } from "@/components/views/git/UnifiedReviewScopeView";
import type { useDiffViewComparisons } from "@/components/views/diffView/useDiffViewComparisons";
import type { DiffData, FileEntry } from "@/components/views/diffView/types";
import { branchRefLabel } from "@/components/views/git/baseBranch";
import { pullRequestFilterChoices } from "@/components/views/git/pullRequestFilter";
import { isSelectedPullRequest } from "@/components/views/git/pullRequestSelection";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { focusedField } from "../host/focus";
import { t, template } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { select, snapshot } from "../state/bind";
import { BranchComparisonSelector } from "./branch-comparison-selector";
import { Button } from "./button";
import { ChangeRequestDiffUnavailable } from "./change-request-diff-unavailable";
import { ChangeScopeSelector } from "./change-scope-selector";
import { CommitDrillHeader } from "./commit-drill-header";
import { CommitListPanel } from "./commit-list-panel";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { EMPTY_COMPARISON_DIFF } from "./diff-data";
import { FileTree } from "./diff-file-navigation";
import { DiffViewOptionsMenu } from "./diff-view-options-menu";
import { dialogOpen } from "./dialog/open-dialogs";
import { GitDiffFindBar } from "./git-diff-find-bar";
import { GitSidebarColumn } from "./git-sidebar-column";
import { Icon } from "./icon";
import { MultiFileDiffEntry } from "./multi-file-diff-entry";
import type { MultiFileDiffEntryProps } from "./multi-file-diff-entry";
import { NestedRepoPicker } from "./nested-repo-picker";
import { PullRequestDrillHeader } from "./pull-request-drill-header";
import { PullRequestListPanel } from "./pull-request-list-panel";
import { ReviewScopeAccordion } from "./review-scope-accordion";
import type { StackedEntryHandles } from "./review-scope-accordion";
import { ReviewScopeDrillPane } from "./review-scope-drill-pane";
import { ReviewSubmitButton } from "./review-submit-button";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";
import type { WorkingFileStepping } from "./unified-working-changes-body";
import { useCommitActions } from "./use-commit-actions";

type Comparisons = ReturnType<typeof useDiffViewComparisons>;
type EntryActions = Pick<MultiFileDiffEntryProps,
  "registerViewerRef" | "onFindWordRequest" | "onFullContextChange" | "findReveal" | "wholeFileComment">;
type FindProps = Parameters<typeof GitDiffFindBar>[0];

export type UnifiedReviewScopeViewProps = ComponentProps<typeof ReactUnifiedReviewScopeView> & {
  bindFileStepping?: (stepping: WorkingFileStepping) => () => void;
  comparisons?: Partial<Comparisons>;
  selectedTurn?: { turnId: string | null; reset: () => void };
  latestTurnFileCount?: number | null;
  primaryRemote?: string | null;
  changeRequestReference?: string;
  providerDescriptor?: Parameters<typeof PullRequestListPanel>[0]["descriptor"];
  isVSCode?: boolean;
  reviewFolded?: boolean;
  onOpenWalkthrough?: () => void;
  reviewedPaths?: ReadonlySet<string>;
  onToggleReviewed?: (path: string, diff: DiffData | null) => void;
  onLiveRowChange?: (path: string, live: boolean) => void;
  onFetchPathsChange?: (paths: ReadonlySet<string>) => void;
  onCommitLimitChange?: (limit: number) => void;
  onLeaveCommentJump?: () => void;
  onFinishCommentJump?: () => void;
  revealRequest?: { path: string; nonce: number; mounted?: boolean };
  find?: FindProps;
  findRevealKey?: string | null;
  entryActions?: (path: string) => EntryActions;
  showsWholeFile?: (path: string) => boolean;
  openingEditorFilePath?: string | null;
  onOpenInEditor?: MultiFileDiffEntryProps["onOpenInEditor"];
  onRetryComparisonDiff?: () => void;
  testID?: string;
};

const noop = () => undefined;
const resolve = () => Promise.resolve();
const NO_FILES: FileEntry[] = [];
const NO_PATHS: ReadonlySet<string> = new Set();
const COMMIT_PAGE_SIZE = 50;
const UI_LABEL = "text-sm leading-5";
const META = "text-[12.5px] leading-[18px]";
const CENTER = "min-h-0 flex-1 items-center justify-center px-6";
const EMPTY_PULLS: Comparisons["prComparison"] = {
  enabled: false, readContext: null, provider: null, selectedSource: null, diffUnavailable: false,
  prs: [], visiblePrs: [], query: "", setQuery: noop,
  filter: { status: "open", people: "any", repository: "", author: "", labels: [] },
  setFilter: noop, stateQualifier: null, peopleQualifier: null,
  loading: false, loadingMore: false, hasMore: false, incompleteProjectIds: [],
  error: null, refresh: resolve, revalidate: resolve, loadMore: resolve, select: noop,
};

export function UnifiedReviewScopeView(props: UnifiedReviewScopeViewProps) {
  const expanded = signal<ReadonlySet<string>>(NO_PATHS);
  const selected = signal<string | null>(null);
  const drilledCommit = signal<string | null>(null);
  const prDrilled = signal(Boolean(props.comparisons?.selectedPr));
  const focusTarget = signal<"drill" | "list" | null>(null);
  const commitLimit = signal(COMMIT_PAGE_SIZE);
  const currentSession = select(useSessionUIStore, (state) => state.currentSessionId);
  const layout = select(useUIStore, (state) => state.diffLayoutPreference === "side-by-side" ? "side-by-side" : "inline");
  const fileLayouts = select(useUIStore, (state) => state.diffFileLayout);
  const wrapLines = select(useUIStore, (state) => state.diffWrapLines);
  const hideWhitespace = select(useUIStore, (state) => state.diffHideWhitespace);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const files = () => props.comparisons?.changedFiles ?? NO_FILES;
  const reviewed = () => props.reviewedPaths ?? NO_PATHS;
  const visibleFiles = () => props.unreviewedOnly ? files().filter((file) => !reviewed().has(file.path)) : files();
  const commitKey = (hash: string | null | undefined) => hash ? JSON.stringify([props.comparisons?.currentBranch, hash]) : null;
  const commitDrilled = () => drilledCommit() !== null && drilledCommit() === commitKey(props.comparisons?.selectedCommitHash);
  const canShowFiles = () => props.activeDiffScope === "commit" ? commitDrilled() : props.activeDiffScope === "pr" ? prDrilled() && Boolean(props.comparisons?.selectedPr) : true;
  const widePath = () => {
    const path = selected();
    if (path && files().some((file) => file.path === path)) {
      return props.unreviewedOnly && reviewed().has(path) ? null : path;
    }
    return visibleFiles()[0]?.path ?? null;
  };
  const sections = new Map<string, ViewRef>();
  let panel: ViewRef | null = null;
  let pendingReveal: string | null = null;
  let scope = `${props.activeDiffScope}:${props.effectiveDirectory ?? ""}`;
  let previousCommit = props.comparisons?.selectedCommitHash;
  let previousPr = props.comparisons?.selectedPr;
  const commitActions = useCommitActions({
    get directory() { return props.effectiveDirectory; },
    onCopyHash: (hash: string) => props.onCopyCommitHash(hash),
    onConflict: props.onCommitConflict,
    onActionSuccess: () => {
      void props.comparisons?.commitComparison?.refresh();
      props.onCommitActionSuccess();
    },
  });

  effect(() => {
    const nextScope = `${props.activeDiffScope}:${props.effectiveDirectory ?? ""}`;
    const commit = props.comparisons?.selectedCommitHash;
    const pr = props.comparisons?.selectedPr;
    const scopeChanged = scope !== nextScope;
    if (scopeChanged) {
      scope = nextScope;
      drilledCommit.set(null);
      pendingReveal = null;
    }
    if (scopeChanged || previousPr !== pr) prDrilled.set(Boolean(pr));
    if (scopeChanged || (props.activeDiffScope === "pr" && previousPr !== pr)) selected.set(null);
    if (scopeChanged || (props.activeDiffScope === "pr" && previousPr !== pr) || (props.activeDiffScope === "commit" && previousCommit !== commit)) {
      expanded.set(NO_PATHS);
    }
    previousCommit = commit;
    previousPr = pr;
  });

  const toggleExpanded = (path: string, value: boolean) => {
    if (value) selected.set(path);
    expanded.update((before) => {
      if (before.has(path) === value) return before;
      const next = new Set(before);
      if (value) next.add(path);
      else next.delete(path);
      return next;
    });
  };
  const reveal = (path: string, revealHeader = true) => {
    toggleExpanded(path, true);
    if (props.isWide || !revealHeader) return;
    pendingReveal = path;
    const section = sections.get(path);
    if (section) {
      pendingReveal = null;
      section.reveal({ animated: false });
    }
  };
  const registerSection = (path: string, ref: ViewRef | null) => {
    if (!ref) {
      sections.delete(path);
      return;
    }
    sections.set(path, ref);
    if (pendingReveal !== path) return;
    pendingReveal = null;
    ref.reveal({ animated: false });
  };
  effect(() => {
    const request = props.revealRequest;
    if (!request || !props.visible) return;
    untracked(() => {
      if (props.unreviewedOnly && reviewed().has(request.path)) props.onChangeUnreviewedOnly?.(false);
      reveal(request.path, !request.mounted);
    });
  });
  effect(() => {
    const path = props.isWide ? widePath() : null;
    const paths = props.isWide ? new Set(path ? [path] : []) : expanded();
    const onChange = props.onFetchPathsChange;
    untracked(() => onChange?.(paths));
  });

  const mark = (path: string, diff: DiffData | null) => {
    const toggle = props.onToggleReviewed;
    if (!toggle) return;
    const wasReviewed = reviewed().has(path);
    toggle(path, diff);
    toggleExpanded(path, wasReviewed);
    if (wasReviewed) return;
    const ordered = visibleFiles();
    const index = ordered.findIndex((file) => file.path === path);
    const next = ordered.find((file, position) => position > index && !reviewed().has(file.path));
    if (index >= 0 && next) {
      panel?.focus();
      reveal(next.path);
    }
  };
  const step = (delta: -1 | 1) => {
    const ordered = visibleFiles();
    const path = props.isWide ? widePath() : selected();
    const at = ordered.findIndex((file) => file.path === path);
    const next = ordered[at < 0 ? (delta === 1 ? 0 : ordered.length - 1) : at + delta];
    if (next) reveal(next.path);
  };
  const reviewCurrent = () => {
    const path = props.isWide ? widePath() : selected();
    if (!path || reviewed().has(path)) return false;
    mark(path, null);
  };
  effect(() => {
    if (!props.visible || !canShowFiles()) return;
    const bind = props.bindFileStepping;
    const unlessEditing = (run: () => boolean | void) => () => (focusedField() || dialogOpen() ? false : run());
    if (bind) return bind({ next: unlessEditing(() => step(1)), previous: unlessEditing(() => step(-1)), reviewNext: unlessEditing(reviewCurrent) });
    return keymap.bind({
      "alt+down": () => { if (!dialogOpen()) step(1); },
      "alt+up": () => { if (!dialogOpen()) step(-1); },
      "alt+shift+down": () => { if (!dialogOpen()) reviewCurrent(); },
    }, { when: "notEditing" });
  });

  const renderEntry = (file: FileEntry, singleFile: boolean, handles?: StackedEntryHandles) => {
    const directory = props.effectiveDirectory;
    if (!directory) return null;
    const data = props.comparisons;
    const turn = props.activeDiffScope === "turn";
    const isExpanded = singleFile || expanded().has(file.path);
    return (
      <Each of={[JSON.stringify([props.activeDiffScope, data?.selectedCommitHash, file.path])]}>{() => <MultiFileDiffEntry
        testID={id(file.path)}
        visible={props.visible}
        directory={directory}
        file={file}
        layout={fileLayouts()[file.path] ?? layout()}
        wrapLines={wrapLines()}
        hideWhitespace={hideWhitespace()}
        isSelected={false}
        isExpanded={isExpanded}
        isMounted={isExpanded}
        singleFile={singleFile}
        onSelect={noop}
        onExpandedChange={singleFile ? noop : toggleExpanded}
        {...handles}
        registerSectionRef={noop}
        showOpenInEditorAction
        isOpeningInEditor={props.openingEditorFilePath === file.path}
        onOpenInEditor={props.onOpenInEditor}
        staged={false}
        initialDiffData={turn ? data?.lastTurnDiffData?.get(file.path) ?? null : null}
        comparisonDiff={turn ? undefined : data?.comparisonDiffData?.get(file.path) ?? EMPTY_COMPARISON_DIFF}
        commentOrigin={turn ? { kind: "turn", turnId: props.selectedTurn?.turnId ?? undefined } : data?.commentOrigin}
        onRetryComparisonDiff={turn ? undefined : props.onRetryComparisonDiff}
        loadFullComparisonDiff={turn ? undefined : data?.loadFullComparisonDiff}
        fullContext={!turn && props.showsWholeFile?.(file.path) === true}
        readOnlyActions
        hunkActionsEnabled={false}
        isReviewed={reviewed().has(file.path)}
        onToggleReviewed={mark}
        {...props.entryActions?.(file.path)}
      />}</Each>
    );
  };

  const message = (text: string, meta = false) => (
    <View testID={id("message")} class={CENTER}><Text class={`${meta ? META : UI_LABEL} text-center text-muted-foreground`}>{text}</Text></View>
  );
  const problem = (error: string, retry: () => void) => (
    <View testID={id("error")} class={`${CENTER} gap-3`}>
      <Text class={`${UI_LABEL} text-center font-semibold text-foreground`}>{t("diffView.state.failedToLoadDiff")}</Text>
      <Text class={`${META} text-center text-muted-foreground`}>{error}</Text>
      <Button testID={id("retry")} label={t("diffView.actions.retry")} variant="outline" size="sm" onPress={retry} />
    </View>
  );
  const loading = () => (
    <View testID={id("loading")} class="min-h-0 flex-1 flex-row items-center justify-center gap-2 text-muted-foreground">
      <Spinner class="size-4" /><Text class={UI_LABEL}>{t("diffView.state.loadingChanges")}</Text>
    </View>
  );
  const emptyOrError = () => {
    const data = props.comparisons;
    const term = data?.prChangeRequestTerm ?? "pullRequest";
    const pulls = data?.prComparison ?? EMPTY_PULLS;
    const active = props.activeDiffScope;
    if (active === "pr" && pulls.diffUnavailable) return <ChangeRequestDiffUnavailable provider={pulls.provider} className="h-full" />;
    if (active === "pr" && !data?.selectedPr) return message(pulls.error ?? template(changeRequestCopy(pulls.loading ? "session.githubPrPicker.loading.pullRequests" : "pullRequestComparison.select", term)));
    if (active === "branch" && !data?.qualifiedBranchBase) return message(t(data?.isBranchBaseResolved ? "gitView.pr.toast.baseBranchRequired" : "diffView.branch.resolvingBase"));
    if (active === "turn" && data?.turnDiffError) return problem(data.turnDiffError, data.retryTurnDiff ?? noop);
    if (active === "turn" && !data?.turnDiffLoaded && currentSession()) return loading();
    const comparisonError = active === "branch" ? data?.branchFilesError : active === "commit" ? data?.commitFilesError : data?.comparison?.error;
    if (active !== "turn" && comparisonError) return problem(comparisonError, () => void data?.comparison?.refresh());
    if ((active === "branch" && data?.branchFiles == null)
        || (active === "commit" && data?.selectedCommitHash && data.commitFiles == null)
        || (active === "pr" && data?.selectedPr && data.comparison?.files == null)) return loading();
    if (files().length > 0) return null;
    if (active === "turn") return message(t("diffView.state.noLastTurnChanges"));
    if (active === "pr") return message(t("walkthrough.blocked.emptyDiff.description"));
    if (active === "commit") return message(t("commitComparison.emptyDiff"));
    return message(data?.qualifiedBranchBase ? t("diffView.branch.empty", { base: branchRefLabel(data.qualifiedBranchBase) }) : t("diffView.state.cleanWorkingTree"));
  };
  const emptyBody = () => emptyOrError() ?? (visibleFiles().length === 0 ? message(t("diffView.reviewed.allReviewed"), true) : null);
  const renderAccordion = () => (
    <ReviewScopeAccordion
      testID={id("accordion")}
      listKey={JSON.stringify([props.effectiveDirectory, props.activeDiffScope, props.comparisons?.selectedCommitHash])}
      files={visibleFiles()}
      expandedFiles={expanded()}
      findRevealKey={props.findRevealKey ?? null}
      registerSectionRef={registerSection}
      onToggle={toggleExpanded}
      onLiveChange={props.onLiveRowChange ?? noop}
      renderEntry={(file: FileEntry, handles: StackedEntryHandles) => renderEntry(file, false, handles)}
    />
  );
  const renderSelectedFile = () => {
    const file = visibleFiles().find((entry) => entry.path === widePath());
    return file ? (
      <ScrollableOverlay testID={id("selected-file")} outerClass="flex-1 min-h-0" disableHorizontal>
        {renderEntry(file, true)}
      </ScrollableOverlay>
    ) : null;
  };
  const renderFileTree = () => (
    <FileTree changedFiles={visibleFiles()} selectedFile={widePath()} onSelectFile={selected.set} reviewedPaths={reviewed()} onToggleReviewed={props.onToggleReviewed ?? noop} testID={id("file-tree")} />
  );
  const onFocused = () => focusTarget.set(null);
  const renderBody = () => {
    const data = props.comparisons;
    if (props.activeDiffScope === "commit") {
      const history = data?.commitComparison;
      const hash = data?.selectedCommitHash;
      const commits = history?.commits ?? [];
      const header = hash ? (
        <CommitDrillHeader
          hash={hash} commit={commits.find((commit) => commit.hash === hash) ?? null} actions={commitActions}
          focusOnMount={focusTarget() === "drill"} onFocused={onFocused} onCopyHash={props.onCopyCommitHash}
          onBack={() => { props.find?.find?.close(); drilledCommit.set(null); focusTarget.set("list"); }}
        />
      ) : null;
      const list = (
        <CommitListPanel
          commits={commits} selectedHash={hash ?? null} loading={history?.loading ?? false} error={history?.error ?? null}
          focusSelected={focusTarget() === "list"} onFocused={onFocused} onRefresh={() => void history?.refresh()}
          hasMore={history?.hasMore ?? false} actions={commitActions} branchDivider={props.branchDivider}
          onLoadMore={() => {
            const limit = commitLimit() + COMMIT_PAGE_SIZE;
            commitLimit.set(limit);
            props.onCommitLimitChange?.(limit);
          }}
          onSelectCommit={(commit: typeof commits[number]) => {
            props.onFinishCommentJump?.();
            data?.chooseCommit?.(commit);
            drilledCommit.set(commitKey(commit.hash));
            focusTarget.set("drill");
          }}
        />
      );
      return <ReviewScopeDrillPane isWide={props.isWide} list={list} header={header} drilled={commitDrilled()} emptyOrError={header ? emptyBody() : null} selectPrompt={message(t("commitComparison.select"), true)} renderFileTree={renderFileTree} renderSelectedFile={renderSelectedFile} renderAccordion={renderAccordion} />;
    }
    if (props.activeDiffScope === "pr") {
      const pulls = data?.prComparison ?? EMPTY_PULLS;
      const source = data?.selectedPr;
      const term = data?.prChangeRequestTerm ?? "pullRequest";
      const header = source ? (
        <PullRequestDrillHeader
          source={source} entry={pulls.prs.find((entry) => isSelectedPullRequest(pulls, entry)) ?? null}
          reference={props.changeRequestReference ?? `#${new NumberFormat().format(source.number)}`} term={term} refreshing={data?.comparison?.loading ?? false}
          focusOnMount={focusTarget() === "drill"} onFocused={onFocused} onRefresh={() => void data?.comparison?.refresh()}
          onBack={() => { props.find?.find?.close(); prDrilled.set(false); focusTarget.set("list"); void pulls.revalidate(); }}
        />
      ) : null;
      const list = (
        <PullRequestListPanel
          testID={id("pulls")}
          comparison={pulls} descriptor={props.providerDescriptor} focusSelected={focusTarget() === "list"} onFocused={onFocused}
          filterChoices={pullRequestFilterChoices(pulls.prs, pulls.filter)}
          onSelect={(entry: typeof pulls.prs[number]) => {
            props.onFinishCommentJump?.();
            pulls.select(entry);
            prDrilled.set(true);
            focusTarget.set("drill");
          }}
        />
      );
      return <ReviewScopeDrillPane isWide={props.isWide} list={list} header={header} drilled={prDrilled()} emptyOrError={header ? emptyBody() : null} selectPrompt={message(template(changeRequestCopy("pullRequestComparison.select", term)), true)} renderFileTree={renderFileTree} renderSelectedFile={renderSelectedFile} renderAccordion={renderAccordion} />;
    }
    const empty = emptyBody();
    if (empty) return empty;
    if (!props.isWide) return renderAccordion();
    return (
      <View class="min-h-0 flex-1 flex-row overflow-hidden">
        <GitSidebarColumn>{renderFileTree()}</GitSidebarColumn>
        <View class="min-w-0 flex-1 flex-col overflow-hidden">{renderSelectedFile()}</View>
      </View>
    );
  };
  return () => {
    const data = props.comparisons;
    const active = props.activeDiffScope;
    const turnId = props.selectedTurn?.turnId;
    const hasFiles = files().length > 0;
    const filesShown = hasFiles && canShowFiles();
    const repositories = props.repositoryOptions;
    const showReview = Boolean(currentSession() && props.onStartReview) && active === "branch" && hasFiles && !props.isVSCode;
    const showWalkthrough = hasFiles && active !== "turn" && !props.isVSCode && (active !== "pr" || Boolean(data?.pullRequestContext));
    const onReview = showReview ? props.onStartReview : undefined;
    const onWalkthrough = showWalkthrough ? props.onOpenWalkthrough : undefined;
    return (
      <>
        {commitActions.dialogs}
        <ContextPanelHeaderToolbar>
          <View testID={id("header")} class="min-w-0 flex-1 flex-row items-center gap-1.5 py-1 pe-1">
            {repositories && repositories.length > 1 && props.onSelectRepository ? (
              <NestedRepoPicker repositories={repositories} selectedRepository={props.effectiveDirectory ?? null} onSelectRepository={props.onSelectRepository} repositoryRoot={props.rootDirectory} />
            ) : props.repositoryName ? (
              <Text class={`${UI_LABEL} min-w-0 shrink-[100] truncate text-muted-foreground`} style={{ direction: "ltr" }}>{props.repositoryName}</Text>
            ) : null}
            <ChangeScopeSelector
              scope={active} historicalTurn={turnId ? { count: data?.turnFileCount ?? null } : null}
              workingCount={props.totalWorkingFileCount} stagedCount={data?.stagedFileCount ?? 0}
              turnCount={(turnId ? props.latestTurnFileCount : data?.turnFileCount) ?? null} branchCount={data?.branchFileCount ?? null}
              commitCount={active === "commit" ? data?.commitFiles?.length ?? null : null}
              prCount={active === "pr" ? data?.comparison?.files?.length ?? null : null}
              showCommitOption={!props.isVSCode} showBranchOption={data?.showBranchOption ?? false} hideStagedOption
              changeRequestTerm={data?.prChangeRequestTerm ?? "pullRequest"}
              onScopeChange={(next: Parameters<typeof props.onScopeChange>[0]) => {
                props.selectedTurn?.reset();
                snapshot(useUIStore).setPendingTurnDiffFile(null);
                props.onScopeChange(next);
              }}
            />
            {active === "branch" ? (
              <Each of={[JSON.stringify([props.effectiveDirectory, data?.currentBranch])]}>{() => <BranchComparisonSelector
                branches={data?.branches?.all ?? []} defaultBranches={data?.branches?.defaultBranches}
                primaryRemote={props.primaryRemote} currentBranch={data?.currentBranch ?? null}
                base={data?.qualifiedBranchBase ?? null} automatic={data?.branchBaseSource !== "chosen"}
                onSelect={(base: string) => {
                  props.onLeaveCommentJump?.();
                  if (props.effectiveDirectory && data?.currentBranch) data.setBaseOverride?.(props.effectiveDirectory, data.currentBranch, base);
                }}
                onSelectAutomatic={() => {
                  props.onLeaveCommentJump?.();
                  if (props.effectiveDirectory && data?.currentBranch) data.clearBaseOverride?.(props.effectiveDirectory, data.currentBranch);
                }}
              />}</Each>
            ) : null}
            <View class="min-w-0 flex-1" />
            {data?.changeRequestReview && data.reviewProvider ? <ReviewSubmitButton review={data.changeRequestReview} provider={data.reviewProvider} /> : null}
            {showReview && !props.reviewFolded ? (
              <Tooltip side="bottom" content={<Text>{t("contextTooltips.diff.review")}</Text>}>
                <Button testID={id("review")} variant="outline" size="sm" class="h-7 shrink-0 gap-1.5 px-2" onPress={onReview} disabled={props.reviewSubmitting} accessibilityLabel={t("diffView.actions.reviewAria")}>
                  {props.reviewSubmitting ? <Spinner class="size-4" /> : <Icon name="search-eye" class="size-4 text-primary" />}
                  <Text class={UI_LABEL}>{t("chat.work.reviewHint.aiReview")}</Text>
                </Button>
              </Tooltip>
            ) : null}
            {showWalkthrough && !props.reviewFolded ? (
              <Tooltip side="bottom" content={<Text>{t("contextTooltips.diff.walkthrough")}</Text>}>
                <Button testID={id("walkthrough")} variant="outline" size="sm" class="h-7 shrink-0 gap-1.5 px-2" onPress={onWalkthrough} accessibilityLabel={t("walkthrough.action.open")}>
                  <Icon name="route" class="size-4" /><Text class={UI_LABEL}>{t("walkthrough.action.open")}</Text>
                </Button>
              </Tooltip>
            ) : null}
            <DiffViewOptionsMenu
              unreviewedOnly={filesShown ? props.unreviewedOnly ?? false : undefined} onChangeUnreviewedOnly={props.onChangeUnreviewedOnly}
              diffWrapLines={wrapLines()} onToggleWrapLines={() => snapshot(useUIStore).setDiffWrapLines(!wrapLines())}
              diffHideWhitespace={hideWhitespace()} onToggleHideWhitespace={() => snapshot(useUIStore).setDiffHideWhitespace(!hideWhitespace())}
              currentLayoutForAllFiles={layout()} onLayoutChange={(mode) => snapshot(useUIStore).setDiffLayoutForAllFiles(mode === "side-by-side" ? mode : "inline")}
              showExpandCollapseAll={filesShown && !props.isWide} anyExpanded={expanded().size > 0}
              onToggleExpandCollapseAll={() => expanded.set(expanded().size ? NO_PATHS : new Set(visibleFiles().map((file) => file.path)))}
              reviewFolded={props.reviewFolded}
              foldedReview={{ step: "data-git-header-review-menu", onStartReview: onReview, reviewSubmitting: props.reviewSubmitting, onOpenWalkthrough: onWalkthrough }}
            />
          </View>
        </ContextPanelHeaderToolbar>
        <View ref={(ref) => { panel = ref; }} testID={props.testID} focusable class="relative min-h-0 flex-1 flex-col overflow-hidden">
          {filesShown && props.find ? <GitDiffFindBar {...props.find} visible={props.visible} /> : null}
          {renderBody()}
        </View>
      </>
    );
  };
}
