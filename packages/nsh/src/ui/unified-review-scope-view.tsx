import { computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import type { ComponentProps } from "react";
import type { UnifiedReviewScopeView as ReactUnifiedReviewScopeView } from "@/components/views/git/UnifiedReviewScopeView";
import type { useDiffViewComparisons } from "@/components/views/diffView/useDiffViewComparisons";
import type { GitLogEntry } from "@/lib/api/types";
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
import { memo, select, snapshot } from "../state/bind";
import { BranchComparisonSelector } from "./branch-comparison-selector";
import { Button } from "./button";
import { cx } from "./class-names";
import { ChangeReviewContext } from "./change-review";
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
import { liveProps, whileShown } from "./live-props";
import { NestedRepoPicker } from "./nested-repo-picker";
import { PullRequestDrillHeader } from "./pull-request-drill-header";
import { PullRequestListPanel } from "./pull-request-list-panel";
import { ReviewScopeAccordion } from "./review-scope-accordion";
import type { StackedEntryHandles } from "./review-scope-accordion";
import { ReviewScopeDrillPane } from "./review-scope-drill-pane";
import { ReviewSubmitButton } from "./review-submit-button";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { toolbarFit } from "./toolbar-fit";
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
  git?: Parameters<typeof useCommitActions>[0]["git"];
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
  drillRequest?: { commitHash: string | null; nonce: number };
  onFilesShownChange?: (shown: boolean) => void;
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

type EmptyState = { kind: "message" | "reviewed" | "error" | "loading" | "unavailable"; text: string };

const HEADER_FIT_STEPS = 3;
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
  const fit = toolbarFit(HEADER_FIT_STEPS, () => {
    const data = props.comparisons;
    return JSON.stringify([
      props.activeDiffScope, props.repositoryName, data?.qualifiedBranchBase, data?.turnFileCount, data?.branchFileCount, data?.commitFiles?.length, data?.comparison?.files?.length,
      Boolean(data?.changeRequestReview), Boolean(currentSession() && props.onStartReview),
    ]);
  });
  const reviewFolded = computed(() => props.reviewFolded === true || fit.step() >= 2);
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
    get git() { return props.git; },
    get onConflict() { return props.onCommitConflict; },
    get onActionSuccess() {
      const { onCommitActionSuccess } = props;
      const history = props.comparisons?.commitComparison;
      return () => {
        void history?.refresh();
        onCommitActionSuccess();
      };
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
  let drilledRequest: UnifiedReviewScopeViewProps["drillRequest"];
  effect(() => {
    const request = props.drillRequest;
    if (!request || request === drilledRequest) return;
    drilledRequest = request;
    untracked(() => {
      if (request.commitHash) drilledCommit.set(commitKey(request.commitHash));
      else prDrilled.set(true);
    });
  });
  const filesShown = memo(() => files().length > 0 && canShowFiles());
  effect(() => {
    const shown = filesShown();
    const report = props.onFilesShownChange;
    untracked(() => report?.(shown));
  });
  let revealed: UnifiedReviewScopeViewProps["revealRequest"];
  effect(() => {
    const request = props.revealRequest;
    if (!request || !props.visible || request === revealed) return;
    revealed = request;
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

  const data = () => props.comparisons;
  const active = computed(() => props.activeDiffScope);
  const directory = computed(() => props.effectiveDirectory);
  const isWide = computed(() => props.isWide);
  const commitHash = computed(() => data()?.selectedCommitHash ?? null);
  const pulls = () => data()?.prComparison ?? EMPTY_PULLS;
  const pullTerm = () => data()?.prChangeRequestTerm ?? "pullRequest";
  const renderEntry = (file: FileEntry, singleFile: boolean, handles?: StackedEntryHandles) => {
    if (!directory()) return null;
    const turn = () => active() === "turn";
    const isExpanded = () => singleFile || expanded().has(file.path);
    return (
      <Each of={[JSON.stringify([active(), commitHash(), file.path])]}>{() => <MultiFileDiffEntry
        testID={id(file.path)}
        visible={props.visible}
        directory={directory() ?? ""}
        file={file}
        layout={fileLayouts()[file.path] ?? layout()}
        wrapLines={wrapLines()}
        hideWhitespace={hideWhitespace()}
        isSelected={false}
        isExpanded={isExpanded()}
        isMounted={isExpanded()}
        singleFile={singleFile}
        onSelect={noop}
        onExpandedChange={singleFile ? noop : toggleExpanded}
        {...handles}
        registerSectionRef={noop}
        showOpenInEditorAction
        isOpeningInEditor={props.openingEditorFilePath === file.path}
        onOpenInEditor={props.onOpenInEditor}
        staged={false}
        initialDiffData={turn() ? data()?.lastTurnDiffData?.get(file.path) ?? null : null}
        comparisonDiff={turn() ? undefined : data()?.comparisonDiffData?.get(file.path) ?? EMPTY_COMPARISON_DIFF}
        commentOrigin={turn() ? { kind: "turn", turnId: props.selectedTurn?.turnId ?? undefined } : data()?.commentOrigin}
        onRetryComparisonDiff={turn() ? undefined : props.onRetryComparisonDiff}
        loadFullComparisonDiff={turn() ? undefined : data()?.loadFullComparisonDiff}
        fullContext={!turn() && props.showsWholeFile?.(file.path) === true}
        readOnlyActions
        hunkActionsEnabled={false}
        isReviewed={reviewed().has(file.path)}
        onToggleReviewed={mark}
        {...liveProps((): Partial<EntryActions> => props.entryActions?.(file.path) ?? {})}
      />}</Each>
    );
  };

  const message = (text: string, meta = false) => (
    <View testID={id("message")} class={CENTER}><Text class={`${meta ? META : UI_LABEL} text-center text-muted-foreground`}>{text}</Text></View>
  );
  const retryEmpty = () => {
    if (active() === "turn") (data()?.retryTurnDiff ?? noop)();
    else void data()?.comparison?.refresh();
  };
  const emptyState = (): EmptyState | null => {
    const now = data();
    const scopeNow = active();
    const comparison = pulls();
    const say = (text: string): EmptyState => ({ kind: "message", text });
    if (scopeNow === "pr" && comparison.diffUnavailable) return { kind: "unavailable", text: comparison.provider ?? "" };
    if (scopeNow === "pr" && !now?.selectedPr) return say(comparison.error ?? template(changeRequestCopy(comparison.loading ? "session.githubPrPicker.loading.pullRequests" : "pullRequestComparison.select", pullTerm())));
    if (scopeNow === "branch" && !now?.qualifiedBranchBase) return say(t(now?.isBranchBaseResolved ? "gitView.pr.toast.baseBranchRequired" : "diffView.branch.resolvingBase"));
    if (scopeNow === "turn" && now?.turnDiffError) return { kind: "error", text: now.turnDiffError };
    if (scopeNow === "turn" && !now?.turnDiffLoaded && currentSession()) return { kind: "loading", text: "" };
    const comparisonError = scopeNow === "branch" ? now?.branchFilesError : scopeNow === "commit" ? now?.commitFilesError : now?.comparison?.error;
    if (scopeNow !== "turn" && comparisonError) return { kind: "error", text: comparisonError };
    if ((scopeNow === "branch" && now?.branchFiles == null)
        || (scopeNow === "commit" && now?.selectedCommitHash && now.commitFiles == null)
        || (scopeNow === "pr" && now?.selectedPr && now.comparison?.files == null)) return { kind: "loading", text: "" };
    if (files().length > 0) return visibleFiles().length === 0 ? { kind: "reviewed", text: t("diffView.reviewed.allReviewed") } : null;
    if (scopeNow === "turn") return say(t("diffView.state.noLastTurnChanges"));
    if (scopeNow === "pr") return say(t("walkthrough.blocked.emptyDiff.description"));
    if (scopeNow === "commit") return say(t("commitComparison.emptyDiff"));
    return say(now?.qualifiedBranchBase ? t("diffView.branch.empty", { base: branchRefLabel(now.qualifiedBranchBase) }) : t("diffView.state.cleanWorkingTree"));
  };
  const empty = memo(emptyState, (before, after) => before?.kind === after?.kind && before?.text === after?.text);
  const isEmpty = computed(() => empty() !== null);
  const emptyBody = () => {
    const state = empty();
    if (!state) return null;
    if (state.kind === "unavailable") return <ChangeRequestDiffUnavailable provider={pulls().provider} className="h-full" />;
    if (state.kind === "loading") return (
      <View testID={id("loading")} class="min-h-0 flex-1 flex-row items-center justify-center gap-2 text-muted-foreground">
        <Spinner class="size-4" /><Text class={UI_LABEL}>{t("diffView.state.loadingChanges")}</Text>
      </View>
    );
    if (state.kind !== "error") return message(state.text, state.kind === "reviewed");
    return (
      <View testID={id("error")} class={`${CENTER} gap-3`}>
        <Text class={`${UI_LABEL} text-center font-semibold text-foreground`}>{t("diffView.state.failedToLoadDiff")}</Text>
        <Text class={`${META} text-center text-muted-foreground`}>{state.text}</Text>
        <Button testID={id("retry")} label={t("diffView.actions.retry")} variant="outline" size="sm" onPress={retryEmpty} />
      </View>
    );
  };
  const renderAccordion = () => (
    <ReviewScopeAccordion
      testID={id("accordion")}
      listKey={JSON.stringify([directory(), active(), commitHash()])}
      files={visibleFiles()}
      expandedFiles={expanded()}
      findRevealKey={props.findRevealKey ?? null}
      registerSectionRef={registerSection}
      onToggle={toggleExpanded}
      onLiveChange={props.onLiveRowChange ?? noop}
      renderEntry={(file: FileEntry, handles: StackedEntryHandles) => renderEntry(file, false, handles)}
    />
  );
  const shownPath = computed(() => {
    const path = widePath();
    return visibleFiles().some((file) => file.path === path) ? path : null;
  });
  const selectedFile = () => {
    const path = shownPath();
    const initial = untracked(visibleFiles).find((file) => file.path === path);
    return initial ? (
      <ScrollableOverlay testID={id("selected-file")} outerClass="flex-1 min-h-0" disableHorizontal>
        {renderEntry(liveProps(whileShown(initial, () => visibleFiles().find((file) => file.path === path))), true)}
      </ScrollableOverlay>
    ) : null;
  };
  const renderSelectedFile = () => <>{selectedFile}</>;
  const renderFileTree = () => (
    <FileTree changedFiles={visibleFiles()} selectedFile={widePath()} onSelectFile={selected.set} reviewedPaths={reviewed()} onToggleReviewed={props.onToggleReviewed ?? noop} testID={id("file-tree")} />
  );
  const onFocused = () => focusTarget.set(null);
  const commits = () => data()?.commitComparison?.commits ?? [];
  const commitHeader = () => (
    <CommitDrillHeader
      hash={commitHash() ?? ""} commit={commits().find((commit) => commit.hash === commitHash()) ?? null} actions={commitActions}
      focusOnMount={focusTarget() === "drill"} onFocused={onFocused} onCopyHash={props.onCopyCommitHash}
      onBack={() => { props.find?.find?.close(); drilledCommit.set(null); focusTarget.set("list"); }}
    />
  );
  const commitList = () => (
    <CommitListPanel
      commits={commits()} selectedHash={commitHash()} loading={data()?.commitComparison?.loading ?? false} error={data()?.commitComparison?.error ?? null}
      focusSelected={focusTarget() === "list"} onFocused={onFocused} onRefresh={() => void data()?.commitComparison?.refresh()}
      hasMore={data()?.commitComparison?.hasMore ?? false} actions={commitActions} branchDivider={props.branchDivider}
      onLoadMore={() => {
        const limit = commitLimit() + COMMIT_PAGE_SIZE;
        commitLimit.set(limit);
        props.onCommitLimitChange?.(limit);
      }}
      onSelectCommit={(commit: GitLogEntry) => {
        props.onFinishCommentJump?.();
        data()?.chooseCommit?.(commit);
        drilledCommit.set(commitKey(commit.hash));
        focusTarget.set("drill");
      }}
    />
  );
  const pullSource = computed(() => data()?.selectedPr ?? null);
  const hasPull = computed(() => pullSource() !== null);
  const pullHeader = () => {
    const initial = hasPull() ? untracked(pullSource) : null;
    if (!initial) return null;
    const source = whileShown(initial, pullSource);
    return (
      <PullRequestDrillHeader
        source={source()} entry={pulls().prs.find((entry) => isSelectedPullRequest(pulls(), entry)) ?? null}
        reference={props.changeRequestReference ?? `#${new NumberFormat().format(source().number)}`} term={pullTerm()} refreshing={data()?.comparison?.loading ?? false}
        focusOnMount={focusTarget() === "drill"} onFocused={onFocused} onRefresh={() => void data()?.comparison?.refresh()}
        onBack={() => { props.find?.find?.close(); prDrilled.set(false); focusTarget.set("list"); void pulls().revalidate(); }}
      />
    );
  };
  const pullList = () => (
    <PullRequestListPanel
      testID={id("pulls")}
      comparison={pulls()} descriptor={props.providerDescriptor} focusSelected={focusTarget() === "list"} onFocused={onFocused}
      filterChoices={pullRequestFilterChoices(pulls().prs, pulls().filter)}
      onSelect={(entry: Comparisons["prComparison"]["prs"][number]) => {
        props.onFinishCommentJump?.();
        pulls().select(entry);
        prDrilled.set(true);
        focusTarget.set("drill");
      }}
    />
  );
  const hasCommit = computed(() => commitHash() !== null);
  const commitPrompt = () => message(t("commitComparison.select"), true);
  const pullPrompt = () => message(template(changeRequestCopy("pullRequestComparison.select", pullTerm())), true);
  const body = () => {
    if (active() === "commit") return (
      <ReviewScopeDrillPane isWide={isWide()} list={commitList} header={hasCommit() ? commitHeader : null} drilled={commitDrilled()} emptyOrError={hasCommit() && isEmpty() ? emptyBody : null} selectPrompt={commitPrompt} renderFileTree={renderFileTree} renderSelectedFile={renderSelectedFile} renderAccordion={renderAccordion} />
    );
    if (active() === "pr") return (
      <ReviewScopeDrillPane isWide={isWide()} list={pullList} header={hasPull() ? pullHeader : null} drilled={prDrilled()} emptyOrError={hasPull() && isEmpty() ? emptyBody : null} selectPrompt={pullPrompt} renderFileTree={renderFileTree} renderSelectedFile={renderSelectedFile} renderAccordion={renderAccordion} />
    );
    if (isEmpty()) return emptyBody;
    if (!isWide()) return renderAccordion();
    return (
      <View class="min-h-0 flex-1 flex-row overflow-hidden">
        <GitSidebarColumn>{renderFileTree()}</GitSidebarColumn>
        <View class="min-w-0 flex-1 flex-col overflow-hidden">{renderSelectedFile()}</View>
      </View>
    );
  };
  const hasFind = computed(() => filesShown() && props.find !== undefined);
  const findBar = () => {
    const find = hasFind() ? untracked(() => props.find) : undefined;
    return find ? <GitDiffFindBar {...liveProps(whileShown(find, () => props.find))} visible={props.visible} /> : null;
  };
  const hasFiles = computed(() => files().length > 0);
  const repositories = () => props.repositoryOptions ?? [];
  const picksRepository = computed(() => repositories().length > 1 && props.onSelectRepository !== undefined);
  const turnId = () => props.selectedTurn?.turnId;
  const showReview = computed(() => Boolean(currentSession() && props.onStartReview) && active() === "branch" && hasFiles() && !props.isVSCode);
  const showWalkthrough = computed(() => hasFiles() && active() !== "turn" && !props.isVSCode && (active() !== "pr" || Boolean(data()?.pullRequestContext)));
  const reviewShown = computed(() => showReview() && !reviewFolded());
  const walkthroughShown = computed(() => showWalkthrough() && !reviewFolded());
  const submits = computed(() => Boolean(data()?.changeRequestReview && data()?.reviewProvider));
  const submitButton = () => {
    const now = submits() ? untracked(data) : undefined;
    if (!now?.changeRequestReview || !now.reviewProvider) return null;
    const review = whileShown(now.changeRequestReview, () => data()?.changeRequestReview);
    const provider = whileShown(now.reviewProvider, () => data()?.reviewProvider);
    return <ReviewSubmitButton review={review()} provider={provider()} />;
  };
  const onReview = () => showReview() ? props.onStartReview : undefined;
  const onWalkthrough = () => showWalkthrough() ? props.onOpenWalkthrough : undefined;
  return (
    <ChangeReviewContext.Provider value={() => props.comparisons?.changeRequestReview ?? null}>
      {commitActions.dialogs}
      <ContextPanelHeaderToolbar>
        <View testID={id("header")} class="min-w-0 flex-1 flex-row overflow-hidden" onLayout={({ bounds }) => fit.onAvailable(bounds.size.width)}>
        <View class={cx("grow flex-row items-center gap-1.5 py-1 pe-1", fit.isLast() ? "min-w-0 shrink" : "shrink-0")} onLayout={({ bounds }) => fit.onContent(bounds.size.width)}>
          {picksRepository() ? (
            <NestedRepoPicker repositories={repositories()} selectedRepository={props.effectiveDirectory ?? null} onSelectRepository={(path: string) => props.onSelectRepository?.(path)} repositoryRoot={props.rootDirectory} />
          ) : props.repositoryName ? (
            <Text class={`${UI_LABEL} min-w-0 shrink-[100] truncate text-muted-foreground`} style={{ direction: "ltr" }}>{props.repositoryName}</Text>
          ) : null}
          <ChangeScopeSelector
            scope={active()} historicalTurn={turnId() ? { count: data()?.turnFileCount ?? null } : null}
            workingCount={props.totalWorkingFileCount} stagedCount={data()?.stagedFileCount ?? 0}
            turnCount={(turnId() ? props.latestTurnFileCount : data()?.turnFileCount) ?? null} branchCount={data()?.branchFileCount ?? null}
            commitCount={active() === "commit" ? data()?.commitFiles?.length ?? null : null}
            prCount={active() === "pr" ? data()?.comparison?.files?.length ?? null : null}
            showCommitOption={!props.isVSCode} showBranchOption={data()?.showBranchOption ?? false} hideStagedOption hideTriggerCount={fit.isLast()}
            changeRequestTerm={data()?.prChangeRequestTerm ?? "pullRequest"}
            onScopeChange={(next: Parameters<typeof props.onScopeChange>[0]) => {
              props.selectedTurn?.reset();
              snapshot(useUIStore).setPendingTurnDiffFile(null);
              props.onScopeChange(next);
            }}
          />
          {active() === "branch" ? (
            <Each of={[JSON.stringify([props.effectiveDirectory, data()?.currentBranch])]}>{() => <BranchComparisonSelector
              branches={data()?.branches?.all ?? []} defaultBranches={data()?.branches?.defaultBranches}
              primaryRemote={props.primaryRemote} currentBranch={data()?.currentBranch ?? null}
              base={data()?.qualifiedBranchBase ?? null} automatic={data()?.branchBaseSource !== "chosen"}
              onSelect={(base: string) => {
                props.onLeaveCommentJump?.();
                const now = data();
                if (props.effectiveDirectory && now?.currentBranch) now.setBaseOverride?.(props.effectiveDirectory, now.currentBranch, base);
              }}
              onSelectAutomatic={() => {
                props.onLeaveCommentJump?.();
                const now = data();
                if (props.effectiveDirectory && now?.currentBranch) now.clearBaseOverride?.(props.effectiveDirectory, now.currentBranch);
              }}
            />}</Each>
          ) : null}
          <View class="min-w-0 flex-1" />
          {submitButton}
          {reviewShown() ? (
            <Tooltip side="bottom" content={<Text>{t("contextTooltips.diff.review")}</Text>}>
              <Button testID={id("review")} variant="outline" size="sm" class={fit.step() >= 1 ? "size-7 shrink-0 px-0" : "h-7 shrink-0 gap-1.5 px-2"} onPress={() => onReview()?.()} disabled={props.reviewSubmitting} accessibilityLabel={t("diffView.actions.reviewAria")}>
                {props.reviewSubmitting ? <Spinner class="size-4" /> : <Icon name="search-eye" class="size-4 text-primary" />}
                {fit.step() >= 1 ? null : <Text class={UI_LABEL}>{t("chat.work.reviewHint.aiReview")}</Text>}
              </Button>
            </Tooltip>
          ) : null}
          {walkthroughShown() ? (
            <Tooltip side="bottom" content={<Text>{t("contextTooltips.diff.walkthrough")}</Text>}>
              <Button testID={id("walkthrough")} variant="outline" size="sm" class={fit.step() >= 1 ? "size-7 shrink-0 px-0" : "h-7 shrink-0 gap-1.5 px-2"} onPress={() => onWalkthrough()?.()} accessibilityLabel={t("walkthrough.action.open")}>
                <Icon name="route" class="size-4" />{fit.step() >= 1 ? null : <Text class={UI_LABEL}>{t("walkthrough.action.open")}</Text>}
              </Button>
            </Tooltip>
          ) : null}
          <DiffViewOptionsMenu
            unreviewedOnly={filesShown() ? props.unreviewedOnly ?? false : undefined} onChangeUnreviewedOnly={props.onChangeUnreviewedOnly}
            diffWrapLines={wrapLines()} onToggleWrapLines={() => snapshot(useUIStore).setDiffWrapLines(!wrapLines())}
            diffHideWhitespace={hideWhitespace()} onToggleHideWhitespace={() => snapshot(useUIStore).setDiffHideWhitespace(!hideWhitespace())}
            currentLayoutForAllFiles={layout()} onLayoutChange={(mode) => snapshot(useUIStore).setDiffLayoutForAllFiles(mode === "side-by-side" ? mode : "inline")}
            showExpandCollapseAll={filesShown() && !props.isWide} anyExpanded={expanded().size > 0}
            onToggleExpandCollapseAll={() => expanded.set(expanded().size ? NO_PATHS : new Set(visibleFiles().map((file) => file.path)))}
            reviewFolded={reviewFolded()}
            foldedReview={{ step: "data-git-header-review-menu", onStartReview: onReview(), reviewSubmitting: props.reviewSubmitting, onOpenWalkthrough: onWalkthrough() }}
          />
        </View>
        </View>
      </ContextPanelHeaderToolbar>
      <View ref={(ref) => { panel = ref; }} testID={props.testID} focusable class="relative min-h-0 flex-1 flex-col overflow-hidden">
        {findBar}
        {body}
      </View>
    </ChangeReviewContext.Provider>
  );
}
