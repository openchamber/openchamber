import { computed, effect, keymap, PanResponder, signal, Text, untracked, View } from "nsh";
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

import { openUrl } from "../host/open-url";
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
import { edgePress } from "./edge-press";
import { GitRepositoryUnreadableState } from "./git-repository-unreadable-state";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { whileShown } from "./live-props";
import { NestedRepoPicker } from "./nested-repo-picker";
import { NestedRepoResolutionStates } from "./nested-repo-resolution-states";
import { PullRequestComparisonSelector } from "./pull-request-comparison-selector";
import { ReviewSubmitButton } from "./review-submit-button";
import { Spinner } from "./spinner";
import { toolbarFit } from "./toolbar-fit";
import { rowTooltip } from "./row-tooltip";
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
type WalkthroughFind = Pick<ReturnType<typeof useWalkthroughFind>, "find" | "revealRequest" | "focusNonce" | "registerViewer" | "openOnWord">;
type ReviewInput = { directory: string; target: WalkthroughTarget; visible: boolean; needsSourceSelection: boolean; revision: string };
type ComparisonInput = { directory: string; currentBranch: string | null; visible: boolean; branch: boolean; commit: boolean; pr: boolean };
const HEADER_FIT_RANKS = ["full", "compact", "tight", "minimal", "narrow"] as const;
type HeaderFit = (typeof HEADER_FIT_RANKS)[number];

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
  commentDirectory?: string;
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
const META = "text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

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
    <View {...edgePress} class="relative w-1 shrink-0 hit-slop-x-1">
      <View testID={props.testID} {...edgePress} {...pan.panHandlers} focusable role="adjustable"
        accessibilityLabel={t("walkthrough.toc.resize")} accessibilityValue={{ min: TOC_MIN_WIDTH, max: props.max, now: props.width }}
        onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}
        style={{ cursor: "col-resize" }}
        class={cx("absolute inset-0 hit-slop-x-1 hover:bg-interactive-selection focus-visible:bg-interactive-selection", dragging() && "bg-interactive-selection")}
      />
    </View>
  );
}

export function WalkthroughView(props: WalkthroughViewProps) {
  const root = () => props.directory;
  const directory = () => props.repository?.gitDirectory ?? root();
  const panelWidth = signal(0);
  const storedTocWidth = select(useUIStore, (state) => state.walkthroughTocWidth);
  const sideBySide = select(useUIStore, (state) => state.diffLayoutPreference === "side-by-side");
  const wrapLines = select(useUIStore, (state) => state.diffWrapLines);
  const showToc = computed(() => panelWidth() === 0 || panelWidth() >= TOC_MIN_PANEL_WIDTH);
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
  const commitScope = computed(() => isChoosing("commit") || props.requestedTarget?.source.kind === "commit");
  const commitHash = () => props.commitComparison?.selectedCommit?.hash ?? (props.requestedTarget?.source.kind === "commit" ? props.requestedTarget.source.hash : null);
  const prScope = computed(() => isChoosing("pr") || props.requestedTarget?.source.kind === "pr");
  const prUnavailable = computed(() => prScope() && props.prComparison?.diffUnavailable === true);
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
  const branchScope = computed(() => isChoosing("branch") || target().source.kind === "branch");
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

  const fit = toolbarFit(HEADER_FIT_RANKS.length - 1, () => {
    const review = props.review;
    return JSON.stringify([
      choice(), props.branchComparison?.base, commitHash(), props.prComparison?.selectedSource?.number, showToc(), Boolean(review), Boolean(review?.view), Boolean(review?.blocked),
      review?.isGenerating, review?.activeLanguage, Boolean(props.comparisonReview?.review),
    ]);
  });
  const rankFit = () => props.headerFit ? HEADER_FIT_RANKS.indexOf(props.headerFit) : fit.step();
  const showOptions = computed(() => rankFit() < 2);
  const showSteps = computed(() => rankFit() < 3);
  const showLabels = computed(() => rankFit() === 0);

  const hasView = computed(() => Boolean(props.review?.view));
  const canChooseModel = computed(() => Boolean(props.review?.view || props.review?.blocked));
  const canGenerate = computed(() => canChooseModel() || props.review?.isGenerating === true);
  const hasPr = computed(() => Boolean(props.prComparison?.selectedSource));
  const selectorKey = computed(() => JSON.stringify([directory(), props.currentBranch]));
  const header = () => (
    <ContextPanelHeaderToolbar>
      <View testID={part("header")} class={cx("min-w-0 flex-row overflow-hidden", props.inPanelHeader ? "flex-1" : "shrink-0 border-b border-oc-edge")} onLayout={({ bounds }) => fit.onAvailable(bounds.size.width)}>
      <View class={cx("grow flex-row items-center gap-2", fit.isLast() ? "min-w-0 shrink" : "shrink-0", props.inPanelHeader ? "py-1 pe-1" : "px-3 py-2")} ref={fit.row} onLayout={fit.onContent}>
        {props.repository?.repositoryOptions ? (
          <View class="shrink-0">
            <NestedRepoPicker repositories={props.repository.repositoryOptions} selectedRepository={props.repository.gitDirectory} repositoryRoot={root()}
              onSelectRepository={(value: string) => { if (root()) props.onSelectRepository?.(root(), value); }} />
          </View>
        ) : null}
        <DropdownMenu open={sourceOpen()} onOpenChange={(open) => sourceOpen.set(open)} align="start" contentClass="w-48"
          trigger={<DropdownTrigger tooltip={rowTooltip(<Text>{t("walkthrough.scope.selectorAria")}</Text>, { side: "bottom" })} testID={part("source")} expanded={sourceOpen()} accessibilityLabel={t("walkthrough.scope.selectorAria")} class="shrink-0">
              {rankFit() >= 4 ? <Icon name={sourceIcon()} class="size-4" /> : <Text>{sourceLabel()}</Text>}
          </DropdownTrigger>}>
          <DropdownMenuRadioGroup value={choice()} onValueChange={changeSource}>
            <DropdownMenuLabel label={t("walkthrough.scope.group.workingTree")} meta />
            {SCOPES.map((item) => <DropdownMenuRadioItem testID={part(`scope-${item}`)} value={item} label={scopeLabel(item)} />)}
            {props.currentBranch ? <><DropdownMenuSeparator /><DropdownMenuRadioItem testID={part("scope-branch")} value="branch" label={t("walkthrough.scope.branch")} /></> : null}
            <DropdownMenuSeparator />
            <DropdownMenuRadioItem testID={part("scope-commit")} value="commit" label={t("commitComparison.mode")} />
            {props.offersChangeRequests ? <DropdownMenuRadioItem testID={part("scope-pr")} value="pr" label={translate(changeRequestCopy("session.githubIntegration.tabs.pullRequests", term()))} /> : null}
          </DropdownMenuRadioGroup>
        </DropdownMenu>
        {branchScope() ? (
          <View class="min-w-0 max-w-48 shrink items-start">
            <Each of={[selectorKey()]}>{() => <BranchComparisonSelector branches={props.branches ?? []} defaultBranches={props.defaultBranches} primaryRemote={props.readContext?.primaryRemote}
              currentBranch={props.currentBranch ?? null} base={props.branchComparison?.base ?? null} automatic={props.branchComparison?.source !== "chosen"} onSelect={setBase} onSelectAutomatic={clearBase} />}</Each>
          </View>
        ) : null}
        {commitScope() ? (
          <View class="min-w-0 max-w-48 shrink items-start">
            <Each of={[selectorKey()]}>{() => <CommitComparisonSelector commits={props.commitComparison?.commits ?? []} selectedHash={commitHash()}
              loading={props.commitComparison?.loading ?? false} error={props.commitComparison?.error ?? null}
              onSelect={(commit) => props.commitComparison?.select(commit)} onRefresh={() => void props.commitComparison?.refresh()} />}</Each>
          </View>
        ) : null}
        <If when={prScope() && !prUnavailable() ? props.prComparison : undefined}>{(comparison) => <View class="min-w-0 max-w-48 shrink"><PullRequestComparisonSelector comparison={comparison()} /></View>}</If>
        <View class="ms-auto shrink-0 flex-row items-center gap-1">
          {showOptions() && prScope() && hasPr() && !prUnavailable() ? <HeaderAction label={t("contextPanel.mode.diff")} title={t("contextTooltips.walkthrough.openChanges")} icon="arrow-left-right" onPress={openChanges} showLabel={showLabels()} testID={part("changes")} /> : null}
          {showOptions() ? <HeaderAction label={t("walkthrough.help.guide")} icon="question" onPress={() => void openUrl("https://docs.openchamber.dev/walkthrough/")} testID={part("guide")} /> : null}
          <If when={showOptions() ? props.review : undefined}>{(review) => <WalkthroughExportMenu review={review()} />}</If>
          <If when={canChooseModel() && showOptions() ? props.review : undefined}>{(review) => <><WalkthroughLanguagePicker review={review()} iconOnly={!showLabels()} class="max-w-40" /><WalkthroughModelPicker review={review()} iconOnly={!showLabels()} class="h-7 min-w-0 max-w-48" /></>}</If>
          <If when={hasView()}>
              {showSteps() ? <HeaderAction label={t("walkthrough.action.previous")} icon="arrow-right-s" iconClass="rotate-180 rtl:rotate-0" onPress={() => props.review?.step(-1)} testID={part("previous")} /> : null}
              <If when={showToc() ? null : reading()}>{(shown) => <WalkthroughStepMenu review={shown().review} view={shown().view} />}</If>
              {showSteps() ? <HeaderAction label={t("walkthrough.action.next")} icon="arrow-right-s" iconClass="rtl:rotate-180" onPress={() => props.review?.step(1)} testID={part("next")} /> : null}
          </If>
          {props.comparisonReview?.review && props.comparisonReview.provider ? <ReviewSubmitButton review={props.comparisonReview.review} provider={props.comparisonReview.provider} labelClass={showLabels() ? undefined : "hidden"} /> : null}
          <If when={canGenerate() && !prUnavailable() && showSteps() ? props.review : undefined}>{(review) => <WalkthroughGenerateButton review={review()} hasView={hasView()} labelClass={showLabels() ? undefined : "hidden"} />}</If>
          {hasView() ? <UnreviewedFilesToggle compact enabled={unreviewed()} onChange={toggleUnreviewed} testID={part("unreviewed")} /> : null}
          <If when={showOptions() ? undefined : props.review}>{(review) => (
            <Popover open={moreOpen()} onOpenChange={({ open }) => moreOpen.set(open)} placement="bottom" align="end" offset={4}
              popupClass={`${DROPDOWN_MENU_POPUP_CLASS} w-64 p-3`}
              trigger={<Button variant="ghost" size="sm" accessibilityLabel={t("walkthrough.options.moreAria")} testID={part("more")}><Icon name="more" class="size-4" /></Button>}>
              <View accessibilityLabel={t("walkthrough.options.title")} role="dialog">
                <WalkthroughOptions review={review()} hasView={hasView()} onOpenChanges={prScope() && props.prComparison?.selectedSource ? openChanges : undefined} allStopsCollapsed={props.reviewedFiles?.allStopsCollapsed ?? false} onToggleAllStopsCollapsed={props.reviewedFiles?.toggleAllStopsCollapsed} onActed={() => moreOpen.set(false)} />
              </View>
            </Popover>
          )}</If>
        </View>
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
    return review.view ? null : <WalkthroughEmptyState review={review} />;
  };
  const reading = computed(() => {
    const review = props.review;
    if (!review?.view || review.blocked || review.showStages) return null;
    return prUnavailable() || prNeedsSelection() || commitNeedsSelection() || branchNeedsBase() ? null : { review, view: review.view };
  });
  const isReading = computed(() => reading() !== null);
  const findOpen = computed(() => props.find?.find.isOpen === true);
  const findBar = () => {
    const open = findOpen() ? untracked(() => props.find) : undefined;
    if (!open) return null;
    const surface = whileShown(open, () => props.find);
    const find = () => surface().find;
    return <DiffFindBar query={find().query} onQueryChange={(query) => find().setQuery(query)} total={find().matches.length} currentIndex={find().currentIndex} isSearching={find().isSearching} failedCount={find().failedCount} onNext={() => find().next()} onPrevious={() => find().previous()} onClose={() => find().close()} focusNonce={surface().focusNonce} />;
  };
  const content = () => {
    const initial = isReading() ? untracked(reading) : null;
    if (!initial) return body(props.review);
    const current = whileShown(initial, reading);
    const review = () => current().review;
    const view = () => current().view;
    const files = () => props.reviewedFiles;
    const reviewed = () => files()?.reviewedPaths ?? EMPTY_PATHS;
    const total = () => files()?.totalFileCount ?? 0;
    return (
      <>
        {showToc() ? (
          <>
            <WalkthroughToc view={view()} activeStopId={review().activeStopId} visitedStopIds={review().visitedStopIds} reviewedPaths={reviewed()} totalFileCount={total()} onSelectStop={(id) => review().handleSelectStop(id)} width={tocWidth()} />
            <TocResize width={tocWidth()} max={maxTocWidth()} ltr={direction() === "ltr"} onWidth={(width) => snapshot(useUIStore).setWalkthroughTocWidth(width)} testID={part("resize")} />
          </>
        ) : null}
        <View class="relative min-h-0 min-w-0 flex-1 flex-col">
          {findBar}
          <WalkthroughStream view={view()} unreviewedOnly={unreviewed()} allFilesReviewed={total() > 0 && reviewed().size === total()} activeStopId={review().activeStopId} scrollToStopId={review().scrollToStopId}
            onActiveStopChange={(id) => review().handleActiveStopChange(id)} onScrollHandled={() => review().clearScrollRequest()} renderSideBySide={sideBySide()} wrapLines={wrapLines()} commentOrigin={props.commentOrigin} commentDirectory={props.commentDirectory} changeRequestReview={props.comparisonReview?.review}
            summary={showToc() ? undefined : view().walkthrough.focus} revealRequest={props.find?.revealRequest} reviewedPaths={reviewed()} onToggleFileReviewed={files()?.toggleFileReviewed}
            collapsedStopIds={files()?.collapsedStopIds} onToggleStopCollapsed={files()?.toggleStopCollapsed} onExpandStop={files()?.expandStop} registerFindViewerRef={props.find?.registerViewer} onFindWordRequest={props.find?.openOnWord} />
        </View>
      </>
    );
  };

  const repositoryState = computed(() => props.repository?.unreadable ? "unreadable"
    : props.repository?.rootIsGitRepo === false && props.repository.isGitRepo !== true ? "unresolved" : "ready");
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col" onLayout={({ bounds }) => panelWidth.set(bounds.size.width)}>
      {repositoryState() === "unreadable" ? <GitRepositoryUnreadableState directory={props.repository?.unreadable?.directory ?? ""} message={props.repository?.unreadable?.message ?? ""} />
        : repositoryState() === "unresolved" ? <NestedRepoResolutionStates root={root()} rootIsGitRepo={props.repository?.rootIsGitRepo ?? null} resolvedIsGitRepo={props.repository?.isGitRepo ?? null} nestedRepos={props.repository?.nestedRepos} onRetryDiscovery={() => { if (root()) props.onRetryDiscovery?.(root()); }} />
        : <>
          {header()}
          <If when={prUnavailable() ? undefined : props.review}>{(review) => <WalkthroughBanners review={review()} view={review().view} />}</If>
          <View class={cx("min-h-0 flex-1", showToc() ? "flex-row" : "flex-col")}>{content}</View>
        </>}
    </View>
  );
}
