import { computed, effect, keymap, openUrl, PanResponder, signal, Text, untracked, View } from "nsh";
import { Popover } from "nsh/base";

import type { useComparisonReview } from "@/components/review/useChangeRequestReview";
import type { useWalkthroughFind } from "@/components/views/walkthrough/useWalkthroughFind";
import type { WalkthroughReview } from "@/components/views/walkthrough/useWalkthroughReview";
import type { useWalkthroughReviewedFiles } from "@/components/views/walkthrough/useWalkthroughReviewedFiles";
import type { useBranchComparisonBase } from "@/hooks/useBranchComparisonBase";
import type { useCommitComparison } from "@/hooks/useCommitComparison";
import type { useNestedGitDirectory } from "@/hooks/useNestedGitDirectory";
import type { usePullRequestComparison } from "@/hooks/usePullRequestComparison";
import type { diffCommentOriginFromTarget } from "@/lib/diffCommentOrigin";
import { gitPushScopeKey, subscribeGitPush } from "@/lib/gitPushEvents";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { useChangeRequestTerm } from "@/lib/source-control/providers/registry";
import type { SourceControlReadContext } from "@/lib/source-control/types";
import type { WalkthroughSource, WalkthroughTarget, WalkthroughWorkingTreeScope } from "@/lib/walkthrough/types";
import { useUIStore } from "@/stores/useUIStore";

import { direction, t, translate } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { BranchComparisonSelector } from "./branch-comparison-selector";
import { Button } from "./button";
import { ChangeRequestDiffUnavailable } from "./change-request-diff-unavailable";
import { cx } from "./class-names";
import { CommitComparisonSelector } from "./commit-comparison-selector";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { DiffFindBar } from "./diff-find-bar";
import { DropdownMenu, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DROPDOWN_MENU_POPUP_CLASS } from "./dropdown-menu/dropdown-menu";
import { DropdownTrigger } from "./dropdown-trigger/dropdown-trigger";
import { GitRepositoryUnreadableState } from "./git-repository-unreadable-state";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { NestedRepoPicker } from "./nested-repo-picker";
import { NestedRepoResolutionStates } from "./nested-repo-resolution-states";
import { PullRequestComparisonSelector } from "./pull-request-comparison-selector";
import { ReviewSubmitButton } from "./review-submit-button";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";
import { UnreviewedFilesToggle } from "./unreviewed-files-toggle";
import { WalkthroughBlocker } from "./walkthrough-blocker";
import { WalkthroughBanners, WalkthroughEmptyState, WalkthroughExportMenu, WalkthroughGenerateButton, WalkthroughLanguagePicker, WalkthroughModelPicker, WalkthroughOptions, WalkthroughStepMenu } from "./walkthrough-controls";
import { WalkthroughStages } from "./walkthrough-stages";
import { WalkthroughStream } from "./walkthrough-stream";
import { WalkthroughToc } from "./walkthrough-toc";

type SourceChoice = "branch" | "commit" | "pr" | WalkthroughWorkingTreeScope;
type PendingSource = { directory: string; kind: "branch" | "commit" | "pr" };
type Repository = ReturnType<typeof useNestedGitDirectory> & { isGitRepo: boolean | null };
type BranchComparison = ReturnType<typeof useBranchComparisonBase>;
type CommitComparison = ReturnType<typeof useCommitComparison>;
type PullRequestComparison = ReturnType<typeof usePullRequestComparison>;
type ReviewedFiles = ReturnType<typeof useWalkthroughReviewedFiles>;
type WalkthroughFind = ReturnType<typeof useWalkthroughFind>;
type ReviewInput = { directory: string; target: WalkthroughTarget; visible: boolean; needsSourceSelection: boolean; revision: string };
type ComparisonInput = { directory: string; currentBranch: string | null; visible: boolean; branch: boolean; commit: boolean; pr: boolean };
type HeaderFit = "full" | "compact" | "tight" | "minimal" | "narrow";

export type WalkthroughViewProps = {
  directory: string;
  visible?: boolean;
  repository?: Repository;
  runtimeKey?: string;
  currentBranch?: string | null;
  branches?: readonly string[];
  defaultBranches?: Readonly<Record<string, string>>;
  readContext?: SourceControlReadContext | null;
  branchComparison?: BranchComparison;
  commitComparison?: CommitComparison;
  prComparison?: PullRequestComparison;
  changeRequestTerm?: ReturnType<typeof useChangeRequestTerm>;
  offersChangeRequests?: boolean;
  requestedTarget?: WalkthroughTarget;
  requestTarget?: (directory: string, target: WalkthroughTarget) => void;
  clearRequestedTarget?: (directory: string) => void;
  review?: WalkthroughReview;
  comparisonReview?: ReturnType<typeof useComparisonReview>;
  reviewedFiles?: ReviewedFiles;
  find?: WalkthroughFind;
  showReviewedFiles?: (show: boolean) => void;
  commentOrigin?: ReturnType<typeof diffCommentOriginFromTarget>;
  panelDirectory?: string;
  inPanelHeader?: boolean;
  headerFit?: HeaderFit;
  onCompare?: (input: ComparisonInput) => void;
  onReview?: (input: ReviewInput) => void;
  onSelectRepository?: (root: string, repository: string) => void;
  onRetryDiscovery?: (root: string) => void;
  onSelectBase?: (directory: string, branch: string, base: string) => void;
  onClearBase?: (directory: string, branch: string) => void;
  testID?: string;
};

const SCOPES = ["all", "staged", "working"] as const;
const TOC_MIN_PANEL_WIDTH = 720;
const TOC_MIN_WIDTH = 180;
const EMPTY_PATHS = new Set<string>();
const CENTER = "flex-1 items-center justify-center gap-3 p-8";
const META = "text-center text-[12.5px] leading-[18px] text-muted-foreground";

const scopeLabel = (scope: WalkthroughWorkingTreeScope) => t(scope === "all" ? "walkthrough.scope.all" : scope === "staged" ? "walkthrough.scope.staged" : "walkthrough.scope.working");

function HeaderAction(props: { label: string; title?: string; icon: IconName; iconClass?: string; onPress: () => void; testID?: string; showLabel?: boolean }) {
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{props.title ?? props.label}</Text>}>
      <Button size="sm" variant="ghost" accessibilityLabel={props.label} onPress={props.onPress} testID={props.testID}>
        <Icon name={props.icon} class={cx("size-4", props.iconClass)} />
        {props.showLabel ? <Text>{props.label}</Text> : null}
      </Button>
    </Tooltip>
  );
}

function TocResize(props: { width: number; max: number; ltr: boolean; onWidth: (width: number) => void; testID?: string }) {
  const focused = signal(false);
  const dragging = signal(false);
  let start = 0;
  const setWidth = (width: number) => props.onWidth(Math.max(TOC_MIN_WIDTH, Math.min(props.max, width)));
  const shift = () => props.ltr ? 1 : -1;
  const step = (amount: number) => setWidth(props.width + amount * shift());
  effect(() => {
    if (!focused()) return;
    return keymap.bind({ left: () => step(-10), right: () => step(10), "shift+left": () => step(-40), "shift+right": () => step(40) }, { when: "always", overFocused: true });
  });
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { start = props.width; dragging.set(true); },
    onPanResponderMove: (_event, gesture) => setWidth(start + gesture.dx * shift()),
    onPanResponderRelease: () => dragging.set(false),
    onPanResponderTerminate: () => dragging.set(false),
  });
  return (
    <View testID={props.testID} {...pan.panHandlers} focusable role="adjustable"
      accessibilityLabel={t("walkthrough.toc.resize")} accessibilityValue={{ min: TOC_MIN_WIDTH, max: props.max, now: props.width }}
      onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}
      class={cx("w-1 shrink-0 hit-slop-x-1 hover:bg-interactive-selection focus-visible:bg-interactive-selection", dragging() && "bg-interactive-selection")}
    />
  );
}

export function WalkthroughView(props: WalkthroughViewProps) {
  const root = () => props.directory;
  const directory = () => props.repository?.gitDirectory ?? root();
  const panelWidth = signal(0);
  const storedTocWidth = select(useUIStore, (state) => state.walkthroughTocWidth);
  const sideBySide = select(useUIStore, (state) => state.diffLayoutPreference === "side-by-side");
  const wrapLines = select(useUIStore, (state) => state.diffWrapLines);
  const showToc = () => panelWidth() === 0 || panelWidth() >= TOC_MIN_PANEL_WIDTH;
  const maxTocWidth = () => Math.max(TOC_MIN_WIDTH, (panelWidth() || TOC_MIN_PANEL_WIDTH) * 0.5);
  const tocWidth = () => Math.min(Math.max(storedTocWidth(), TOC_MIN_WIDTH), maxTocWidth());
  const scope = signal<WalkthroughWorkingTreeScope>("all");
  const pendingSource = signal<PendingSource | null>(null);
  const pushRevision = signal(0);
  const sourceOpen = signal(false);
  const moreOpen = signal(false);
  const unreviewed = signal(false);
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  effect(() => {
    const runtimeKey = props.runtimeKey;
    const currentDirectory = directory();
    if (!runtimeKey || !currentDirectory) return;
    const key = gitPushScopeKey(currentDirectory, runtimeKey);
    return subscribeGitPush((event) => { if (event === key) pushRevision.update((revision) => revision + 1); });
  });

  const isChoosing = (kind: PendingSource["kind"]) => pendingSource()?.directory === directory() && pendingSource()?.kind === kind && !props.requestedTarget;
  const branchSource = computed<Extract<WalkthroughSource, { kind: "branch" }> | null>(() => {
    const base = props.branchComparison?.base;
    return base && props.currentBranch ? { kind: "branch", baseRef: base, headRef: props.currentBranch } : null;
  });
  const commitScope = () => isChoosing("commit") || props.requestedTarget?.source.kind === "commit";
  const commitHash = () => props.commitComparison?.selectedCommit?.hash ?? (props.requestedTarget?.source.kind === "commit" ? props.requestedTarget.source.hash : null);
  const prScope = () => isChoosing("pr") || props.requestedTarget?.source.kind === "pr";
  const prUnavailable = () => prScope() && props.prComparison?.diffUnavailable === true;
  const branchScope = () => isChoosing("branch") || target().source.kind === "branch";
  const branchNeedsBase = () => isChoosing("branch") || (target().source.kind === "branch" && branchSource() === null);
  const commitNeedsSelection = () => isChoosing("commit") || (commitScope() && !commitHash());
  const prNeedsSelection = () => prScope() && !props.prComparison?.selectedSource;
  const target = computed<WalkthroughTarget>(() => {
    const selectedPr = props.prComparison?.selectedSource;
    const context = props.readContext;
    if (prScope() && selectedPr && props.prComparison?.readContext && context) return { source: selectedPr, context };
    const hash = commitHash();
    if (commitScope() && hash) return { source: { kind: "commit", hash } };
    if (props.requestedTarget?.source.kind === "branch") return { source: branchSource() ?? props.requestedTarget.source };
    return props.requestedTarget ?? { source: { kind: "working-tree", scope: scope() } };
  });
  const request = (value: WalkthroughTarget) => {
    props.requestTarget?.(directory(), value);
    pendingSource.set(null);
  };

  effect(() => {
    const resolved = target();
    const branch = branchSource();
    if (isChoosing("branch") && branch) untracked(() => request({ source: branch }));
    else if (isChoosing("commit") && resolved.source.kind === "commit") untracked(() => request(resolved));
    else if (isChoosing("pr") && "context" in resolved) untracked(() => request(resolved));
  });
  effect(() => {
    const current = directory();
    const branch = branchScope();
    const commit = commitScope();
    const pr = prScope();
    const currentBranch = props.currentBranch ?? null;
    const visible = props.visible !== false;
    const compare = props.onCompare;
    if (current) untracked(() => compare?.({ directory: current, currentBranch, visible, branch, commit, pr }));
  });
  effect(() => {
    const input: ReviewInput = {
      directory: directory(), target: target(), visible: props.visible !== false,
      needsSourceSelection: branchNeedsBase() || commitNeedsSelection() || prNeedsSelection() || prUnavailable(),
      revision: JSON.stringify([target().source.kind === "branch" ? props.branchComparison?.revision ?? "" : "", target().source.kind === "pr" ? pushRevision() : 0]),
    };
    const onReview = props.onReview;
    if (input.visible && input.directory && !props.repository?.unreadable && (props.repository?.rootIsGitRepo !== false || props.repository.isGitRepo === true)) {
      untracked(() => onReview?.(input));
    }
  });

  const changeSource = (value: string) => {
    sourceOpen.set(false);
    const branch = branchSource();
    if (value === "branch" && branch) {
      request({ source: branch });
      return;
    }
    props.clearRequestedTarget?.(directory());
    if (value === "pr" || value === "branch" || value === "commit") {
      pendingSource.set({ directory: directory(), kind: value });
      return;
    }
    pendingSource.set(null);
    if (value === "all" || value === "staged" || value === "working") scope.set(value);
  };
  const choice = (): SourceChoice => {
    if (prScope()) return "pr";
    if (commitScope()) return "commit";
    if (branchScope()) return "branch";
    const source = target().source;
    return source.kind === "working-tree" ? source.scope : source.kind;
  };
  const term = () => props.changeRequestTerm ?? "pullRequest";
  const sourceLabel = () => {
    const selected = choice();
    if (selected === "pr") return translate(changeRequestCopy("session.githubIntegration.tabs.pullRequests", term()));
    if (selected === "commit") return t("commitComparison.mode");
    if (selected === "branch") return t("walkthrough.scope.branch");
    return scopeLabel(selected);
  };
  const sourceIcon = (): IconName => prScope() ? "git-pull-request" : commitScope() ? "git-commit" : branchScope() ? "git-branch" : "file-edit";
  const openChanges = () => snapshot(useUIStore).openContextPanelTab(props.panelDirectory ?? root(), { mode: "diff", diffScope: "pr", targetDirectory: root() });
  const setBase = (base: string) => { if (directory() && props.currentBranch) props.onSelectBase?.(directory(), props.currentBranch, base); };
  const clearBase = () => { if (directory() && props.currentBranch) props.onClearBase?.(directory(), props.currentBranch); };
  const toggleUnreviewed = (enabled: boolean) => {
    unreviewed.set(enabled);
    props.showReviewedFiles?.(!enabled);
  };

  const rankFit = () => ["full", "compact", "tight", "minimal", "narrow"].indexOf(props.headerFit ?? "full");
  const showOptions = () => rankFit() < 2;
  const showSteps = () => rankFit() < 3;
  const showLabels = () => rankFit() === 0;

  const header = (review: WalkthroughReview | undefined) => (
    <ContextPanelHeaderToolbar>
      <View testID={part("header")} class={cx("min-w-0 flex-row items-center gap-2 overflow-hidden", props.inPanelHeader ? "flex-1 py-1 pe-1" : "shrink-0 border-b border-oc-edge px-3 py-2")}>
        {props.repository?.repositoryOptions ? (
          <View class="shrink-0">
            <NestedRepoPicker repositories={props.repository.repositoryOptions} selectedRepository={props.repository.gitDirectory} repositoryRoot={root()}
              onSelectRepository={(value: string) => { if (root()) props.onSelectRepository?.(root(), value); }} />
          </View>
        ) : null}
        <DropdownMenu open={sourceOpen()} onOpenChange={(open) => sourceOpen.set(open)} align="start" contentClass="w-48"
          trigger={<Tooltip side="bottom" sideOffset={6} content={<Text>{t("walkthrough.scope.selectorAria")}</Text>}>
            <DropdownTrigger testID={part("source")} expanded={sourceOpen()} accessibilityLabel={t("walkthrough.scope.selectorAria")} class="shrink-0">
              {rankFit() >= 4 ? <Icon name={sourceIcon()} class="size-4" /> : <Text>{sourceLabel()}</Text>}
            </DropdownTrigger>
          </Tooltip>}>
          <DropdownMenuRadioGroup value={choice()} onValueChange={changeSource}>
            <DropdownMenuLabel label={t("walkthrough.scope.group.workingTree")} />
            {SCOPES.map((item) => <DropdownMenuRadioItem testID={part(`scope-${item}`)} value={item} label={scopeLabel(item)} />)}
            {props.currentBranch ? <><DropdownMenuSeparator /><DropdownMenuRadioItem testID={part("scope-branch")} value="branch" label={t("walkthrough.scope.branch")} /></> : null}
            <DropdownMenuSeparator />
            <DropdownMenuRadioItem testID={part("scope-commit")} value="commit" label={t("commitComparison.mode")} />
            {props.offersChangeRequests ? <DropdownMenuRadioItem testID={part("scope-pr")} value="pr" label={translate(changeRequestCopy("session.githubIntegration.tabs.pullRequests", term()))} /> : null}
          </DropdownMenuRadioGroup>
        </DropdownMenu>
        {branchScope() ? (
          <View class="min-w-0 shrink">
            <BranchComparisonSelector branches={props.branches ?? []} defaultBranches={props.defaultBranches} primaryRemote={props.readContext?.primaryRemote}
              currentBranch={props.currentBranch ?? null} base={props.branchComparison?.base ?? null} automatic={props.branchComparison?.source !== "chosen"} onSelect={setBase} onSelectAutomatic={clearBase} />
          </View>
        ) : null}
        {commitScope() ? (
          <View class="min-w-0 shrink">
            <CommitComparisonSelector commits={props.commitComparison?.commits ?? []} selectedHash={commitHash()}
              loading={props.commitComparison?.loading ?? false} error={props.commitComparison?.error ?? null}
              onSelect={(commit) => props.commitComparison?.select(commit)} onRefresh={() => void props.commitComparison?.refresh()} />
          </View>
        ) : null}
        {prScope() && !prUnavailable() && props.prComparison ? <View class="min-w-0 shrink"><PullRequestComparisonSelector comparison={props.prComparison} /></View> : null}
        <View class="ms-auto shrink-0 flex-row items-center gap-1">
          {showOptions() && prScope() && props.prComparison?.selectedSource && !prUnavailable() ? <HeaderAction label={t("contextPanel.mode.diff")} title={t("contextTooltips.walkthrough.openChanges")} icon="arrow-left-right" onPress={openChanges} showLabel={showLabels()} testID={part("changes")} /> : null}
          {showOptions() ? <HeaderAction label={t("walkthrough.help.guide")} icon="question" onPress={() => void openUrl("https://docs.openchamber.dev/walkthrough/")} testID={part("guide")} /> : null}
          {review && showOptions() ? <WalkthroughExportMenu review={review} /> : null}
          {review && (review.view || review.blocked) && showOptions() ? <><WalkthroughLanguagePicker review={review} class="max-w-40" /><WalkthroughModelPicker review={review} class="h-7 min-w-0 max-w-48" /></> : null}
          {review?.view ? (
            <>
              {showSteps() ? <HeaderAction label={t("walkthrough.action.previous")} icon="arrow-right-s" iconClass="rotate-180 rtl:rotate-0" onPress={() => review.step(-1)} testID={part("previous")} /> : null}
              {!showToc() ? <WalkthroughStepMenu review={review} view={review.view} /> : null}
              {showSteps() ? <HeaderAction label={t("walkthrough.action.next")} icon="arrow-right-s" iconClass="rtl:rotate-180" onPress={() => review.step(1)} testID={part("next")} /> : null}
            </>
          ) : null}
          {props.comparisonReview?.review && props.comparisonReview.provider ? <ReviewSubmitButton review={props.comparisonReview.review} provider={props.comparisonReview.provider} labelClass={showLabels() ? undefined : "hidden"} /> : null}
          {review && !prUnavailable() && (review.view || review.blocked || review.isGenerating) && showSteps() ? <WalkthroughGenerateButton review={review} hasView={Boolean(review.view)} labelClass={showLabels() ? undefined : "hidden"} /> : null}
          {review?.view ? <UnreviewedFilesToggle compact enabled={unreviewed()} onChange={toggleUnreviewed} testID={part("unreviewed")} /> : null}
          {review && !showOptions() ? (
            <Popover open={moreOpen()} onOpenChange={({ open }) => moreOpen.set(open)} placement="bottom" align="end" offset={4}
              popupClass={`${DROPDOWN_MENU_POPUP_CLASS} w-64 p-3`}
              trigger={<Button variant="ghost" size="sm" accessibilityLabel={t("walkthrough.options.moreAria")} testID={part("more")}><Icon name="more" class="size-4" /></Button>}>
              <View accessibilityLabel={t("walkthrough.options.title")} role="dialog">
                <WalkthroughOptions review={review} hasView={Boolean(review.view)} onOpenChanges={prScope() && props.prComparison?.selectedSource ? openChanges : undefined} allStopsCollapsed={props.reviewedFiles?.allStopsCollapsed ?? false} onToggleAllStopsCollapsed={props.reviewedFiles?.toggleAllStopsCollapsed} onActed={() => moreOpen.set(false)} />
              </View>
            </Popover>
          ) : null}
        </View>
      </View>
    </ContextPanelHeaderToolbar>
  );

  const body = (review: WalkthroughReview | undefined) => {
    if (prUnavailable()) return <ChangeRequestDiffUnavailable provider={props.prComparison?.provider ?? null} className="p-8" />;
    if (prNeedsSelection()) return <View class={CENTER}>
      {props.prComparison?.error || props.prComparison?.loading ? null : <Icon name="git-pull-request" class="size-6 text-muted-foreground" />}
      <Text class={META}>{props.prComparison?.error ?? (props.prComparison?.loading ? translate(changeRequestCopy("session.githubPrPicker.loading.pullRequests", term())) : translate(changeRequestCopy("pullRequestComparison.pickAbove", term())))}</Text>
    </View>;
    if (commitNeedsSelection()) return <View class={CENTER}>{props.commitComparison?.loading ? <Spinner class="size-6" /> : <Text class={META}>{props.commitComparison?.error ?? t("commitComparison.noCommits")}</Text>}</View>;
    if (branchNeedsBase()) return <View class={CENTER}>{!props.branchComparison?.resolved && props.currentBranch ? <Spinner class="size-6 text-muted-foreground" /> : <Text class={META}>{t("gitView.pr.toast.baseBranchRequired")}</Text>}</View>;
    if (!review) return null;
    if (review.blocked) return <WalkthroughBlocker reason={review.blocked.reason} model={review.blocked.model} requiredChars={review.blocked.requiredChars} availableChars={review.blocked.availableChars} onRetry={review.retry} onModelSaved={review.switchToSavedModel} />;
    if (review.showStages) return <View class={CENTER}><WalkthroughStages progress={review.stageProgress} /></View>;
    const view = review.view;
    if (!view) return <WalkthroughEmptyState review={review} />;
    const files = props.reviewedFiles;
    const find = props.find;
    const reviewed = files?.reviewedPaths ?? EMPTY_PATHS;
    const total = files?.totalFileCount ?? 0;
    return (
      <>
        {showToc() ? (
          <>
            <WalkthroughToc view={view} activeStopId={review.activeStopId} visitedStopIds={review.visitedStopIds} reviewedPaths={reviewed} totalFileCount={total} onSelectStop={review.handleSelectStop} width={tocWidth()} />
            <TocResize width={tocWidth()} max={maxTocWidth()} ltr={direction() === "ltr"} onWidth={(width) => snapshot(useUIStore).setWalkthroughTocWidth(width)} testID={part("resize")} />
          </>
        ) : null}
        <View class="relative min-h-0 min-w-0 flex-1 flex-col">
          {find?.find.isOpen ? <DiffFindBar query={find.find.query} onQueryChange={find.find.setQuery} total={find.find.matches.length} currentIndex={find.find.currentIndex} isSearching={find.find.isSearching} failedCount={find.find.failedCount} onNext={find.find.next} onPrevious={find.find.previous} onClose={find.find.close} focusNonce={find.focusNonce} /> : null}
          <WalkthroughStream view={view} unreviewedOnly={unreviewed()} allFilesReviewed={total > 0 && reviewed.size === total} activeStopId={review.activeStopId} scrollToStopId={review.scrollToStopId}
            onActiveStopChange={review.handleActiveStopChange} onScrollHandled={review.clearScrollRequest} renderSideBySide={sideBySide()} wrapLines={wrapLines()} commentOrigin={props.commentOrigin} changeRequestReview={props.comparisonReview?.review}
            summary={showToc() ? undefined : view.walkthrough.focus} revealRequest={find?.revealRequest} reviewedPaths={reviewed} onToggleFileReviewed={files?.toggleFileReviewed}
            collapsedStopIds={files?.collapsedStopIds} onToggleStopCollapsed={files?.toggleStopCollapsed} onExpandStop={files?.expandStop} registerFindViewerRef={find?.registerViewer} onFindWordRequest={find?.openOnWord} />
        </View>
      </>
    );
  };

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col" onLayout={({ bounds }) => panelWidth.set(bounds.size.width)}>
      {props.repository?.unreadable ? <GitRepositoryUnreadableState directory={props.repository.unreadable.directory} message={props.repository.unreadable.message} />
        : props.repository?.rootIsGitRepo === false && props.repository.isGitRepo !== true ? <NestedRepoResolutionStates root={root()} rootIsGitRepo={props.repository.rootIsGitRepo} resolvedIsGitRepo={props.repository.isGitRepo} nestedRepos={props.repository.nestedRepos} onRetryDiscovery={() => { if (root()) props.onRetryDiscovery?.(root()); }} />
        : <>
          {header(props.review)}
          {!prUnavailable() && props.review ? <WalkthroughBanners review={props.review} view={props.review.view} /> : null}
          <View class={cx("min-h-0 flex-1", showToc() ? "flex-row" : "flex-col")}>{body(props.review)}</View>
        </>}
    </View>
  );
}
