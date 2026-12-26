import { computed, effect, Image, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type { ComponentProps } from "react";

import { commitRequestRepository, commitRequestShown } from "@/apps/mobileChangesCommitRequest";
import type { MobileChangesCommitRequest } from "@/apps/mobileChangesCommitRequest";
import type { MobileComparisonFileList as ReactFileList } from "@/apps/MobileComparisonFileList";
import type { ComparisonDiff, MobileDiffData } from "@/apps/MobileDiffDetail";
import type { MobileDiffDetail as ReactDetail } from "@/apps/MobileDiffDetail";
import type { MobileChangesRepository } from "@/apps/useMobileWorkingChanges";
import type { ReviewSubmitButton as ReactReviewSubmit } from "@/components/review/ReviewSubmitButton";
import type { ReviewFlowDialog as ReactReviewFlow } from "@/components/session/ReviewFlowDialog";
import { isBranchScopeAvailable } from "@/components/views/branchDiffScope";
import { branchRefLabel } from "@/components/views/git/baseBranch";
import type { BranchComparisonSelector as ReactBranchBase } from "@/components/views/git/BranchComparisonSelector";
import type { BranchSelector as ReactBranch } from "@/components/views/git/BranchSelector";
import type { ChangeRequestDiffUnavailable as ReactUnavailable } from "@/components/views/git/ChangeRequestDiffUnavailable";
import type { ChangesPanel as ReactPanel } from "@/components/views/git/ChangesPanel";
import type { CommitComparisonSelector as ReactCommitBase } from "@/components/views/git/CommitComparisonSelector";
import type { CommitSection as ReactCommit } from "@/components/views/git/CommitSection";
import type { ConflictDialog as ReactConflict } from "@/components/views/git/ConflictDialog";
import type { ContributorDestinationDialog as ReactContributor } from "@/components/views/git/ContributorDestinationDialog";
import type { DirtyBranchSwitchDialog as ReactDirtySwitch } from "@/components/views/git/DirtyBranchSwitchDialog";
import type { GitOperationStatus as ReactOperation } from "@/components/views/git/GitOperationStatus";
import type { GitPanelSyncActions as ReactSync } from "@/components/views/git/GitPanelSyncActions";
import type { InProgressOperationBanner as ReactBanner } from "@/components/views/git/InProgressOperationBanner";
import type { PublishDialog as ReactPublish } from "@/components/views/git/PublishDialog";
import type { PullRequestComparisonSelector as ReactPullRequest } from "@/components/views/git/PullRequestComparisonSelector";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import type { ChangesMode, ChangesRoute, MobileChangesInitialDiff } from "@/hooks/useMobileChangesNavigation";
import type { GitStatus } from "@/lib/api/types";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { findFileRepository } from "@/lib/nestedRepositories";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { normalizePath } from "@/lib/pathNormalization";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";

import { t, template } from "../lib/i18n";
import { BranchComparisonSelector } from "./branch-comparison-selector";
import { Button } from "./button";
import { ChangeRequestDiffUnavailable } from "./change-request-diff-unavailable";
import { ChangesPanel } from "./changes-panel";
import { CommitComparisonSelector } from "./commit-comparison-selector";
import { CommitSection } from "./commit-section";
import { ConflictDialog } from "./conflict-dialog";
import { ContributorDestinationDialog } from "./contributor-destination-dialog";
import { DirtyBranchSwitchDialog } from "./dirty-branch-switch-dialog";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { BranchSelector } from "./git-branch-selector";
import { IdentityDropdown } from "./git-header";
import { GitOperationStatus } from "./git-operation-status";
import { GitPanelSyncActions } from "./git-panel-sync-actions";
import { GitRepositoryUnreadableState } from "./git-repository-unreadable-state";
import { icons } from "./icons";
import { Icon } from "./icon";
import { liveProps } from "./live-props";
import { InProgressOperationBanner } from "./in-progress-operation-banner";
import { MobileComparisonFileList } from "./mobile-comparison-file-list";
import { MobileChangesState, MobileCleanState, MobileDiffDetail } from "./mobile-diff-detail";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { MobileWalkthroughScreen } from "./mobile-walkthrough-screen";
import type { MobileWalkthroughScreenProps } from "./mobile-walkthrough-screen";
import { NestedRepoResolutionStates } from "./nested-repo-resolution-states";
import { PublishDialog } from "./publish-dialog";
import { PullRequestComparisonSelector } from "./pull-request-comparison-selector";
import { ReviewFlowDialog } from "./review-flow-dialog";
import { ReviewSubmitButton } from "./review-submit-button";
import { RepositoryConfigurationDialog } from "./source-control-binding-settings";
import { SpacePreparing } from "./space-preparing";
import { UnreviewedFilesToggle } from "./unreviewed-files-toggle";

type Panel = ComponentProps<typeof ReactPanel>;
type BranchProps = ComponentProps<typeof ReactBranch>;
type BranchBase = ComponentProps<typeof ReactBranchBase>;
type CommitBase = ComponentProps<typeof ReactCommitBase>;
type PullRequestBase = ComponentProps<typeof ReactPullRequest>;
type Commit = ComponentProps<typeof ReactCommit>;
type FileList = ComponentProps<typeof ReactFileList>["files"];
type Review = ComponentProps<typeof ReactReviewSubmit>;
type Detail = ComponentProps<typeof ReactDetail>;
type Expansion = NonNullable<Detail["pendingContextExpansion"]>;

type Comparison = {
  key: string | null;
  files: FileList | null;
  error?: string | null;
  loading?: boolean;
  revision?: string | number;
  refresh: () => void;
  commentOrigin?: DiffCommentOrigin;
  reviewed: ReadonlySet<string>;
  toggleReview: (path: string) => void;
};
type Turn = {
  files: FileList;
  data: ReadonlyMap<string, MobileDiffData>;
  loaded?: boolean;
  settled: boolean;
  error?: string | null;
  reviewed: ReadonlySet<string>;
  toggleReview: (path: string) => void;
  retry: () => void;
};
type ComparisonDetail = {
  diff: ComparisonDiff;
  full: MobileDiffData | null;
  expansion: Expansion | null;
  expand: (request: Expansion) => void;
  retry: () => void;
};
type SurfaceNavigation = {
  mode: ChangesMode;
  route: ChangesRoute;
  turnId?: string;
  turnPending: boolean;
  unreviewedOnly: boolean;
  setUnreviewedOnly: (enabled: boolean) => void;
  changeMode: (mode: ChangesMode) => void;
  setRoute: (route: ChangesRoute) => void;
};
type WorkingDetail = {
  diff: MobileDiffData | null;
  error?: string | null;
  unavailableReason?: Detail["unavailableReason"];
};
type Working = {
  headerName?: string | null;
  groups: Panel["groups"];
  panel: Omit<Panel, "scrollSurface" | "groups" | "rowsBefore" | "rowsAfter">;
  rowsFor?: (groups: Panel["groups"], empty: JSX.Element) => {
    before?: ReadonlyMap<string, readonly { key: string; node: JSX.Element }[]>;
    after?: readonly { key: string; node: JSX.Element }[];
  };
  hasRepositoryRows?: boolean;
  shownGroups?: Panel["groups"];
  detail?: (entry: WorkingEntry) => WorkingDetail;
  detailVersion?: (entry: WorkingEntry) => number;
  readDiff?: (entry: WorkingEntry, signal: AbortSignal) => Promise<void>;
  isReviewed?: (entry: WorkingEntry) => boolean;
  toggleReviewed?: (entry: WorkingEntry) => void;
  filesIn: (directory: string) => GitStatus["files"];
};
export type MobileChangesModel = {
  runtimeKey?: string;
  sessionId?: string | null;
  isGitRepo?: boolean | null;
  loadingStatus?: boolean;
  status?: GitStatus | null;
  navigation?: SurfaceNavigation;
  detail?: ComparisonDetail;
  working?: Working;
  turn?: Turn;
  comparison?: Comparison;
  branch?: BranchProps;
  branchBase?: BranchBase & { resolved: boolean; unavailable?: boolean };
  commitBase?: CommitBase;
  pullRequestBase?: PullRequestBase["comparison"];
  prNumber?: number | null;
  prTerm?: Parameters<typeof changeRequestCopy>[1];
  prProvider?: ComponentProps<typeof ReactUnavailable>["provider"];
  prUnavailable?: boolean;
  prLoading?: boolean;
  prError?: string | null;
  commit?: Commit;
  identity?: Parameters<typeof IdentityDropdown>[0];
  sync?: ComponentProps<typeof ReactSync>;
  operation?: ComponentProps<typeof ReactOperation>;
  banner?: ComponentProps<typeof ReactBanner>;
  conflict?: Omit<ComponentProps<typeof ReactConflict>, "onNavigatedToChat">;
  dirtySwitch?: ComponentProps<typeof ReactDirtySwitch>;
  publish?: ComponentProps<typeof ReactPublish>;
  publishConfirmation?: JSX.Element;
  contributor?: ComponentProps<typeof ReactContributor>;
  review?: Review;
  reviewFlow?: Pick<ComponentProps<typeof ReactReviewFlow>, "submitting" | "onConfirm">;
  walkthroughTarget?: WalkthroughTarget | null;
  commentTarget?: { path: string; sourceKey: string; targetLine: Detail["targetLine"] };
  renderWalkthrough?: (screen: MobileWalkthroughScreenProps) => JSX.Element;
  commentUnavailablePath?: string;
  onCommentTargetReached?: () => void;
  clearCommentTargets?: () => void;
  onActivate?: (directory: string) => void;
  onRetryDiscovery?: () => void;
};

export type MobileChangesSurfaceProps = {
  onClose?: () => void;
  initialDiff?: MobileChangesInitialDiff | null;
  initialCommit?: MobileChangesCommitRequest | null;
  visible?: boolean;
  closing?: boolean;
  onNavigatedToChat?: () => void;
  rootDirectory?: string;
  repository?: MobileChangesRepository;
  requestedRepository?: string | null;
  spacePreparing?: boolean;
  model?: MobileChangesModel;
  testID?: string;
};
type PaneProps = MobileChangesSurfaceProps & { rootDirectory: string; repository: MobileChangesRepository };
type Navigation = { owner: string; mode: ChangesMode; route: ChangesRoute };
const LIST: ChangesRoute = { type: "list" };
const EMPTY_REPOSITORY: MobileChangesRepository = {
  gitDirectory: null, rootIsGitRepo: null, nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: false, unreadable: null,
};
const switchedCommits = new WeakSet<MobileChangesCommitRequest>();
const shownCommits = new WeakSet<MobileChangesCommitRequest>();
const part = (root: string | undefined, name: string) => root ? `${root}-${name}` : undefined;

export function MobileChangesSurface(props: MobileChangesSurfaceProps) {
  const root = () => normalizePath(props.rootDirectory) ?? "";
  const repository = () => {
    const discovered = props.repository ?? EMPTY_REPOSITORY;
    const selected = props.requestedRepository;
    return selected && discovered.repositoryOptions?.includes(selected) ? { ...discovered, gitDirectory: selected } : discovered;
  };
  effect(() => {
    const request = props.initialCommit;
    const directory = root();
    if (untracked(() => props.model?.navigation) || !request || !directory || switchedCommits.has(request)) return;
    const target = commitRequestRepository(directory, request);
    if (target) {
      switchedCommits.add(request);
      untracked(() => (props.model?.onActivate ?? repository().activate)?.(target));
    }
  });
  return <>{props.spacePreparing ? <SpacePreparing /> : <MobileChangesPane {...props} rootDirectory={root()} repository={repository()} />}</>;
}

export function MobileChangesPane(props: PaneProps) {
  const model = () => props.model;
  const owner = () => JSON.stringify([model()?.runtimeKey, props.rootDirectory]);
  const directory = () => props.repository.gitDirectory ?? props.rootDirectory;
  const visible = computed(() => props.visible !== false && !props.closing);
  const navigation = signal<Navigation>({ owner: owner(), mode: "working", route: LIST });
  const hosted = () => model()?.navigation;
  const mode = computed(() => hosted()?.mode ?? (navigation().owner === owner() ? navigation().mode : "working"));
  const route = computed(() => hosted()?.route ?? (navigation().owner === owner() ? navigation().route : LIST));
  const turnId = computed(() => hosted()?.turnId);
  const turnPending = () => hosted()?.turnPending === true;
  const ownUnreviewed = signal(false);
  const unreviewed = () => hosted()?.unreviewedOnly ?? ownUnreviewed();
  const setUnreviewed = (enabled: boolean) => (hosted()?.setUnreviewedOnly ?? ownUnreviewed.set)(enabled);
  const modeOpen = signal(false);
  const configuring = signal(false);
  const reviewOpen = signal(false);
  const retry = signal(0);
  const working = () => model()?.working;
  const comparison = () => model()?.comparison;
  const turn = () => model()?.turn;
  const branch = () => model()?.status?.current ?? null;
  const groups = () => working()?.groups ?? [];
  const shownGroups = () => working()?.shownGroups ?? groups();
  const allWorkingReviewed = computed(() => groups().length > 0 && shownGroups().length === 0);
  const comparisonData = () => mode() === "turn" ? turn() : comparison();
  const listKey = () => mode() === "working" ? `${owner()}|working` : mode() === "turn" ? `${owner()}|turn|${model()?.sessionId ?? ""}` : comparison()?.key ? `${owner()}|${comparison()?.key}` : null;
  const listReady = () => mode() === "working" || (mode() === "turn" ? turn()?.settled === true : comparison()?.files != null);
  const go = (next: ChangesRoute) => {
    const host = hosted();
    if (host) host.setRoute(next);
    else navigation.set({ ...navigation(), owner: owner(), mode: mode(), route: next });
  };
  const chooseMode = (next: ChangesMode) => {
    modeOpen.set(false);
    model()?.clearCommentTargets?.();
    const host = hosted();
    if (host) host.changeMode(next);
    else navigation.set({ owner: owner(), mode: next, route: LIST });
  };
  const repositories = () => [...(props.repository.rootIsGitRepo && props.rootDirectory ? [props.rootDirectory] : []), ...(props.repository.repositoryOptions ?? [])];
  const location = (path: string) => {
    const absolute = toAbsoluteFilePath(props.rootDirectory, path);
    const root = findFileRepository(absolute, repositories()) ?? directory();
    const relative = absolute.startsWith(`${root}/`) ? absolute.slice(root.length + 1) : path;
    return { repository: root, path: path.endsWith("/") && !relative.endsWith("/") ? `${relative}/` : relative };
  };
  const detailEntry = computed((): WorkingEntry | null => {
    const current = route();
    if (current.type !== "diff") return null;
    const known = current.repository ? { repository: current.repository, path: current.path } : props.repository.repositoriesKnown ? location(current.path) : null;
    return known ? { ...known, section: current.staged ? "staged" : "unstaged" } : null;
  });
  const workingRead = computed(() => working()?.readDiff);
  const hasWorkingFile = computed(() => {
    const entry = detailEntry();
    return !!entry && working()?.filesIn(entry.repository).some((file) => file.path === entry.path) === true;
  });
  const workingDetail = () => {
    const entry = detailEntry();
    return entry ? working()?.detail?.(entry) : null;
  };

  effect(() => {
    const request = props.initialDiff;
    if (untracked(hosted) || !request?.path || request.scope === "turn") return;
    untracked(() => {
      chooseMode("working");
      go({ type: "diff", path: request.path, staged: request.staged });
    });
  });
  effect(() => {
    const request = props.initialCommit;
    if (untracked(hosted) || !request || shownCommits.has(request) || !commitRequestShown(directory(), request)) return;
    shownCommits.add(request);
    untracked(() => chooseMode("commit"));
  });
  effect(() => { if (!visible()) modeOpen.set(false); });
  const hasDiff = computed(() => Boolean(workingDetail()?.diff));
  const detailVersion = computed(() => {
    const entry = detailEntry();
    return entry ? working()?.detailVersion?.(entry) : undefined;
  });
  effect(() => {
    const entry = detailEntry();
    const read = workingRead();
    retry();
    detailVersion();
    if (!entry || !hasWorkingFile() || !visible() || !read || hasDiff()) return;
    const controller = new AbortController();
    void untracked(() => read(entry, controller.signal)).catch(() => undefined);
    return () => controller.abort();
  });

  const modeLabel = (pick: ChangesMode) => {
    if (pick === "working") return t("mobile.nav.changes");
    if (pick === "turn") return t("diffView.scope.lastTurn");
    if (pick === "pr") return template(changeRequestCopy("session.githubIntegration.tabs.pullRequests", model()?.prTerm ?? "pullRequest"));
    return t(pick === "branch" ? "diffView.scope.branch" : "commitComparison.mode");
  };
  const activeModeLabel = () => mode() === "turn" && turnId() ? t("diffView.scope.earlierTurn") : modeLabel(mode());
  const sourceLabel = () => {
    const data = model();
    if (mode() === "branch" && data?.branchBase?.base) return branchRefLabel(data.branchBase.base);
    if (mode() === "commit") return data?.commitBase?.selectedHash?.slice(0, 8);
    return mode() === "pr" && data?.prNumber ? `#${data.prNumber}` : null;
  };
  const allReviewed = () => <MobileChangesState message={t("diffView.reviewed.allReviewed")} />;
  const loading = () => <MobileChangesState loading message={t("diffView.state.loadingChanges")} />;
  const empty = () => <MobileCleanState />;
  const repoName = () => working()?.headerName ? <Text style={{ direction: "ltr" }} class="min-w-0 max-w-[40%] shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{working()?.headerName}</Text> : null;
  const close = () => props.onClose ? (
    <Button variant="ghost" size="icon" testID={part(props.testID, "close")} class={MOBILE_HEADER_BUTTON_CLASS} accessibilityLabel={t("mobile.surface.closeAria")} onPress={props.onClose}>
      <Icon name="close" class="size-5" accessibilityElementsHidden />
    </Button>
  ) : null;
  const publishDialog = () => {
    const publish = model()?.publish;
    return publish ? <PublishDialog {...publish} /> : null;
  };
  const contributorDialog = () => {
    const contributor = model()?.contributor;
    return contributor ? <ContributorDestinationDialog {...contributor} /> : null;
  };
  const networkDialogs = () => (
    <>
      {publishDialog()}
      {model()?.publishConfirmation}
      {contributorDialog()}
    </>
  );
  const listState = (body: JSX.Element) => (
    <View testID={props.testID} class="h-full flex-col overflow-hidden bg-background text-foreground">
      {networkDialogs()}
      <View class={MOBILE_HEADER_CLASS}>
        {close()}
        <View class="min-w-0 flex-1 px-1">
          <Text role="header" accessibilityLevel={2} class={MOBILE_HEADER_TITLE_CLASS}>{t("mobile.nav.changes")}</Text>
          <Text class="truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{branch() || directory()}</Text>
        </View>
        {repoName()}
      </View>
      <View class="min-h-0 flex-1">{body}</View>
    </View>
  );
  const failed = (error: string, onPress: () => void) => (
    <View class="h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold">{t("diffView.state.failedToLoadDiff")}</Text>
      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{error}</Text>
      <Button testID={part(props.testID, "retry")} variant="outline" size="lg" label={t("diffView.actions.retry")} onPress={onPress} />
    </View>
  );
  const comparisonList = () => {
    const data = model();
    const state = comparisonData();
    if (mode() === "pr" && data?.prUnavailable) return <ChangeRequestDiffUnavailable provider={data.prProvider ?? null} className="h-full" />;
    if (mode() === "pr" && !data?.prNumber) return <MobileChangesState loading={data?.prLoading} message={data?.prError ?? template(changeRequestCopy(data?.prLoading ? "session.githubPrPicker.loading.pullRequests" : "pullRequestComparison.select", data?.prTerm ?? "pullRequest"))} />;
    if (mode() === "branch" && !data?.branchBase?.base) return <MobileChangesState loading={!data?.branchBase?.resolved} message={t(data?.branchBase?.resolved ? "gitView.pr.toast.baseBranchRequired" : "diffView.branch.resolvingBase")} />;
    if (mode() === "commit" && !data?.commitBase?.selectedHash) {
      const commitBase = data?.commitBase;
      return (
        <View class="h-full flex-col items-center justify-center gap-3 px-6 text-center">
          {commitBase?.loading ? <Image src={icons["loader-4"]} class="size-5 animate-spin tint-current text-muted-foreground" accessibilityElementsHidden /> : null}
          <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{commitBase?.loading ? t("diffView.state.loadingChanges") : commitBase?.error ?? t("commitComparison.noCommits")}</Text>
          {commitBase?.error ? <Button variant="outline" size="lg" label={t("diffView.actions.retry")} onPress={commitBase.onRefresh} /> : null}
        </View>
      );
    }
    if (state?.error) return failed(state.error, () => mode() === "turn" ? turn()?.retry() : comparison()?.refresh());
    if (mode() === "turn" && !state && !data?.sessionId && !turnPending()) return <MobileChangesState message={t("diffView.state.noLastTurnChanges")} />;
    if (!state?.files || mode() === "turn" && (!(turn()?.loaded ?? turn()?.settled) || turnPending())) return loading();
    if (!state.files.length) {
      if (mode() === "turn") return <MobileChangesState message={t("diffView.state.noLastTurnChanges")} />;
      return <MobileChangesState icon={mode() === "branch"} message={mode() === "branch" ? t("diffView.branch.empty", { base: sourceLabel() ?? "" }) : t(mode() === "commit" ? "commitComparison.emptyDiff" : "walkthrough.blocked.emptyDiff.description")} />;
    }
    const files = unreviewed() ? state.files.filter(({ path }) => !state.reviewed.has(path)) : state.files;
    if (!files.length) return allReviewed();
    return <MobileComparisonFileList files={files} memoryKey={listKey()} memoryReady={listReady()} onSelect={(path: string) => {
      const key = comparison()?.key;
      if (mode() === "turn") go({ type: "turn", path });
      else if (key) go({ type: "comparison", path, sourceKey: key });
    }} />;
  };
  const workingList = () => {
    const state = working();
    if (!state || (!state.hasRepositoryRows && !groups().length)) return empty();
    const rows = state.rowsFor?.(shownGroups(), allWorkingReviewed() ? allReviewed() : null);
    return (
      <View class="min-h-0 flex-1 flex-col">
        <View class="min-h-0 flex-1 overflow-hidden px-2 pt-1">
          {allWorkingReviewed() && !state.hasRepositoryRows ? allReviewed() : (
            <ChangesPanel {...state.panel} groups={shownGroups()} isMobile headerBackgroundClassName="bg-transparent" rowsBefore={rows?.before} rowsAfter={rows?.after} onRevertAll={unreviewed() ? undefined : state.panel.onRevertAll} memoryKey={listKey()} memoryReady={listReady()} />
          )}
        </View>
        {offersCommit() ? (
          <View class="shrink-0 border-t border-edge-muted bg-background px-4 py-3">
            {commitSection()}
          </View>
        ) : null}
      </View>
    );
  };
  const offersCommit = computed(() => Boolean(model()?.isGitRepo && model()?.commit));
  const commitSection = () => <If when={model()?.commit}>{(commit) => <CommitSection {...liveProps(commit)} isMobile />}</If>;
  const comparisonSelector = () => {
    if (!visible()) return null;
    return (
      <>
        <If when={mode() === "branch" ? model()?.branchBase : undefined}>{(base) => <BranchComparisonSelector mobile {...liveProps(base)} />}</If>
        <If when={mode() === "commit" ? model()?.commitBase : undefined}>{(base) => <CommitComparisonSelector mobile {...liveProps(base)} />}</If>
        <If when={mode() === "pr" ? model()?.pullRequestBase : undefined}>{(base) => <PullRequestComparisonSelector mobile comparison={base()} />}</If>
      </>
    );
  };
  const reviewSubmit = () => {
    const review = model()?.review;
    if (!visible() || mode() !== "pr" || !review) return null;
    return <ReviewSubmitButton review={review.review} provider={review.provider} voteLabels={review.voteLabels} class={review.className} labelClass={review.labelClassName} />;
  };
  const walkthroughTarget = () => {
    const target = model()?.walkthroughTarget;
    return target?.source.kind === "working-tree" && mode() !== "working" ? null : target;
  };
  const header = () => (
    <View class="shrink-0 flex-row flex-wrap items-center gap-2 border-b border-edge px-3 py-2">
      {close()}
      <DropdownMenu
        open={modeOpen()} onOpenChange={modeOpen.set} align="start"
        trigger={<Button testID={part(props.testID, "mode")} variant="ghost" accessibilityLabel={t("diffView.scope.selectorAria")} class={`${dropdownTriggerVariants({ size: "mobile" })} shrink-0`}>
          <DropdownTriggerEdges />
          <Text>{mode() === "pr" ? model()?.prTerm === "mergeRequest" ? "MR" : "PR" : activeModeLabel()}</Text>
          <Icon name="arrow-down-s" class="size-4" accessibilityElementsHidden />
        </Button>}
      >
        <DropdownMenuRadioGroup value={mode() === "turn" && turnId() ? "historical-turn" : mode()} onValueChange={(value) => {
          if (value === "working" || value === "turn" || value === "branch" || value === "commit" || value === "pr") chooseMode(value);
        }}>
          <DropdownMenuRadioItem testID={part(props.testID, "mode-working")} value="working" label={modeLabel("working")} class="min-h-8" />
          {mode() === "turn" && turnId() ? <DropdownMenuRadioItem value="historical-turn" label={t("diffView.scope.earlierTurn")} /> : null}
          {(["turn", "branch", "commit", "pr"] as const).map((scope) =>
            scope === "branch" && !isBranchScopeAvailable(branch(), model()?.branchBase?.base ?? null) ? null : (
              <DropdownMenuRadioItem testID={part(props.testID, `mode-${scope}`)} value={scope} label={modeLabel(scope)} class="min-h-8" />
            ))}
        </DropdownMenuRadioGroup>
      </DropdownMenu>
      {repoName()}
      {(mode() === "working" ? groups().length > 0 : !!comparisonData()?.files?.length) ? <UnreviewedFilesToggle enabled={unreviewed()} onChange={setUnreviewed} /> : null}
      {comparisonSelector()}
      {visible() && mode() === "pr" && model()?.prNumber ? (
        <Button variant="ghost" size="sm" disabled={comparison()?.loading} accessibilityLabel={t("session.githubIssuePicker.actions.refresh")} onPress={() => comparison()?.refresh()}><Icon name="refresh" accessibilityElementsHidden /></Button>
      ) : null}
      {walkthroughTarget() ? (
        <Button testID={part(props.testID, "walkthrough")} variant="ghost" size="icon" class="ms-auto shrink-0" accessibilityLabel={t("walkthrough.action.open")} onPress={() => go({ type: "walkthrough" })}>
          <Icon name="route" class="size-5" accessibilityElementsHidden />
        </Button>
      ) : null}
      {reviewSubmit()}
      {mode() === "working" && model()?.sessionId && model()?.status?.files?.length && model()?.reviewFlow ? (
        <Button variant="outline" class={walkthroughTarget() ? "shrink-0" : "ms-auto shrink-0"} disabled={model()?.reviewFlow?.submitting} accessibilityLabel={t("diffView.actions.reviewAria")} onPress={() => reviewOpen.set(true)}>
          <Icon name={model()?.reviewFlow?.submitting ? "loader-4" : "search-eye"} accessibilityElementsHidden />
          <Text>{t("chat.work.reviewHint.aiReview")}</Text>
        </Button>
      ) : null}
    </View>
  );

  const showsList = computed(() => {
    const data = model();
    const repo = props.repository;
    const current = route();
    if (!directory() || repo.unreadable) return false;
    if (repo.rootIsGitRepo === false && data?.isGitRepo !== true && !working()?.hasRepositoryRows) return false;
    if (data?.loadingStatus && data.isGitRepo == null || data?.commentUnavailablePath) return false;
    if (current.type === "walkthrough") return !data?.walkthroughTarget;
    return current.type !== "diff" && current.type !== "turn" && !(current.type === "comparison" && comparison()?.key === current.sourceKey);
  });
  const otherScreen = () => {
    const data = model();
    const repo = props.repository;
    const current = route();
    if (!directory()) return listState(<MobileChangesState message={t("gitView.empty.selectSessionOrDirectory")} />);
    if (repo.unreadable) return listState(<GitRepositoryUnreadableState directory={repo.unreadable.directory} message={repo.unreadable.message} />);
    if (repo.rootIsGitRepo === false && data?.isGitRepo !== true && !working()?.hasRepositoryRows) {
      return listState(turnPending() && !turn()?.error ? loading() : <NestedRepoResolutionStates root={props.rootDirectory} rootIsGitRepo={repo.rootIsGitRepo} resolvedIsGitRepo={data?.isGitRepo ?? null} nestedRepos={repo.nestedRepos} onRetryDiscovery={() => data?.onRetryDiscovery?.()} />);
    }
    if (data?.loadingStatus && data.isGitRepo == null) return listState(<MobileChangesState loading message={t("gitView.loading.checkingRepository")} />);
    if (data?.commentUnavailablePath) return <MobileDiffDetail path={data.commentUnavailablePath} diff={null} fileExists unavailableReason="nested_repository" onBack={() => data.clearCommentTargets?.()} />;
    if (current.type === "diff") {
      const entry = detailEntry();
      const detail = workingDetail();
      const file = entry ? working()?.filesIn(entry.repository).find((item) => item.path === entry.path) : undefined;
      const relativeRoot = entry?.repository.startsWith(`${props.rootDirectory}/`) ? entry.repository.slice(props.rootDirectory.length + 1) : null;
      return <MobileDiffDetail
        path={entry?.path ?? current.path} previousPath={file?.previousPath} diff={detail?.diff ?? null} staged={current.staged}
        fileExists={!entry || !!file} error={detail?.error} unavailableReason={detail?.unavailableReason}
        commentLabel={entry && relativeRoot ? `${relativeRoot}/${entry.path}` : undefined}
        isReviewed={entry ? working()?.isReviewed?.(entry) : false}
        onToggleReviewed={entry ? () => working()?.toggleReviewed?.(entry) : undefined}
        onBack={() => go(LIST)} onRetry={() => retry.update((value) => value + 1)}
      />;
    }
    if (current.type === "walkthrough" && data?.walkthroughTarget) {
      const target = data.walkthroughTarget;
      const screen: MobileWalkthroughScreenProps = {
        get directory() { return directory(); },
        get target() { return walkthroughTarget() ?? target; },
        get visible() { return visible(); },
        get subtitle() { return [working()?.headerName, activeModeLabel(), sourceLabel()].filter(Boolean).join(" · "); },
        get revision() { return String(comparison()?.revision ?? ""); },
        onBack: () => go(LIST),
      };
      return data.renderWalkthrough?.(screen) ?? <MobileWalkthroughScreen {...screen} />;
    }
    if (current.type === "turn" || current.type === "comparison" && comparison()?.key === current.sourceKey) {
      const state = comparisonData();
      const detail = data?.detail;
      const compared = detail?.diff;
      const isTurn = current.type === "turn";
      const file = state?.files?.find((item) => item.path === current.path);
      const target = data?.commentTarget;
      return <MobileDiffDetail
        path={current.path} previousPath={file?.previousPath}
        subtitle={[activeModeLabel(), sourceLabel()].filter(Boolean).join(" · ")}
        diff={isTurn ? turn()?.data.get(current.path) ?? null : detail?.full ?? (compared?.status === "ready" ? compared.diff : null)}
        fileExists={isTurn ? !!file : !state?.files || !!file}
        commentOrigin={isTurn ? undefined : comparison()?.commentOrigin}
        targetLine={!isTurn && target?.path === current.path && target.sourceKey === comparison()?.key ? target.targetLine : null}
        onTargetReached={data?.onCommentTargetReached}
        error={isTurn ? null : comparison()?.error ?? (compared?.status === "error" ? compared.message : null)}
        isReviewed={state?.reviewed.has(current.path)}
        onToggleReviewed={state?.files ? () => state.toggleReview(current.path) : undefined}
        onBack={() => { data?.clearCommentTargets?.(); go(LIST); }}
        onRetry={detail?.retry}
        onExpandContextRequest={!isTurn && compared?.status === "ready" ? detail?.expand : undefined}
        pendingContextExpansion={isTurn ? null : detail?.expansion} contextLoading={!isTurn && !!detail?.expansion && !detail.full}
      />;
    }
    return null;
  };
  const list = () => {
    const data = model();
    return (
      <View testID={props.testID} class="h-full flex-col overflow-hidden bg-background text-foreground">
        {networkDialogs()}
        {header()}
        {data?.reviewFlow ? <ReviewFlowDialog open={reviewOpen()} onOpenChange={reviewOpen.set} projectDirectory={props.rootDirectory || null} {...data.reviewFlow} /> : null}
        {mode() === "working" && data?.isGitRepo ? (
          <View class="shrink-0 flex-row items-center gap-2 px-3 py-2">
            <View class="min-w-0 flex-1">{data.branch ? <BranchSelector {...data.branch} isMobile /> : null}</View>
            {data.identity ? <IdentityDropdown {...data.identity} onConfigure={() => configuring.set(true)} /> : null}
            {data.sync ? <GitPanelSyncActions {...data.sync} /> : null}
          </View>
        ) : null}
        <RepositoryConfigurationDialog open={configuring()} onOpenChange={configuring.set} directory={directory()} />
        {data?.operation ? <GitOperationStatus className="mx-3 mt-3" {...data.operation} /> : null}
        {mode() === "working" && data?.banner ? <InProgressOperationBanner {...data.banner} /> : null}
        <View class="min-h-0 flex-1">{mode() === "working" ? workingList() : comparisonList()}</View>
        {data?.conflict ? <ConflictDialog {...data.conflict} onNavigatedToChat={props.onNavigatedToChat} /> : null}
        {data?.dirtySwitch ? <DirtyBranchSwitchDialog {...data.dirtySwitch} /> : null}
      </View>
    );
  };
  return <>{showsList() ? list() : otherScreen()}</>;
}
