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
import { isFilePathWithinDirectory, isSameRepoFile, toAbsoluteFilePath } from "@/lib/path-utils";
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
import { isStagedStatusFile, isWorkingStatusFile } from "./diff-data";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { BranchSelector } from "./git-branch-selector";
import { IdentityDropdown } from "./git-header";
import { GitOperationStatus } from "./git-operation-status";
import { GitPanelSyncActions } from "./git-panel-sync-actions";
import { GitRepositoryUnreadableState } from "./git-repository-unreadable-state";
import { icons } from "./icons";
import { Icon } from "./icon";
import { InProgressOperationBanner } from "./in-progress-operation-banner";
import { MobileComparisonFileList } from "./mobile-comparison-file-list";
import { MobileChangesState, MobileCleanState, MobileDiffDetail } from "./mobile-diff-detail";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { MobileWalkthroughScreen } from "./mobile-walkthrough-screen";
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
type FinishStatus = { files: GitStatus["files"] } | { error: string };

type Comparison = {
  key: string | null;
  files: FileList | null;
  error?: string | null;
  loading?: boolean;
  revision?: string | number;
  refresh: () => void;
  loadDiff: (path: string, signal: AbortSignal) => Promise<ComparisonDiff>;
  fullDiff?: (path: string, signal: AbortSignal) => Promise<MobileDiffData>;
  commentOrigin?: DiffCommentOrigin;
  reviewed: ReadonlySet<string>;
  toggleReview: (path: string) => void;
};
type Turn = {
  files: FileList;
  data: ReadonlyMap<string, MobileDiffData>;
  settled: boolean;
  error?: string | null;
  reviewed: ReadonlySet<string>;
  toggleReview: (path: string) => void;
  retry: () => void;
};
type WorkingDetail = {
  diff: MobileDiffData | null;
  error?: string | null;
  unavailableReason?: Detail["unavailableReason"];
};
type Working = {
  headerName?: string | null;
  groups: Panel["groups"];
  panel: Omit<Panel, "groups" | "rowsBefore" | "rowsAfter">;
  rowsFor?: (groups: Panel["groups"], empty: JSX.Element) => {
    before?: ReadonlyMap<string, readonly { key: string; node: JSX.Element }[]>;
    after?: readonly { key: string; node: JSX.Element }[];
  };
  hasRepositoryRows?: boolean;
  shownGroups?: (onlyUnreviewed: boolean) => Panel["groups"];
  detail?: (entry: WorkingEntry) => WorkingDetail;
  readDiff?: (entry: WorkingEntry, signal: AbortSignal) => Promise<void>;
  isReviewed?: (entry: WorkingEntry) => boolean;
  toggleReviewed?: (entry: WorkingEntry) => WorkingEntry | null;
  filesIn: (directory: string) => GitStatus["files"];
  onOpenDiffChange?: (callback: (directory: string, path: string, staged: boolean) => void) => () => void;
};
export type MobileChangesModel = {
  runtimeKey?: string;
  sessionId?: string | null;
  isGitRepo?: boolean | null;
  loadingStatus?: boolean;
  status?: GitStatus | null;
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
  commentTarget?: { path: string; sourceKey: string; targetLine?: Detail["targetLine"]; needsFullContext?: boolean };
  commentUnavailablePath?: string;
  onCommentTargetReached?: () => void;
  clearCommentTargets?: () => void;
  onModeChange?: (mode: ChangesMode) => void;
  onTurnRequest?: (request: MobileChangesInitialDiff | null) => void;
  onActivate?: (directory: string) => void;
  onRetryDiscovery?: () => void;
  readStatus?: (directory: string, signal: AbortSignal) => Promise<FinishStatus>;
  openFile?: (path: string, signal: AbortSignal) => Promise<boolean>;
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
type Navigation = { owner: string; mode: ChangesMode; route: ChangesRoute; turnId?: string };
const LIST: ChangesRoute = { type: "list" };
const EMPTY_REPOSITORY: MobileChangesRepository = {
  gitDirectory: null, rootIsGitRepo: null, nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: false, unreadable: null,
};
const switchedCommits = new WeakSet<MobileChangesCommitRequest>();
const shownCommits = new WeakSet<MobileChangesCommitRequest>();
const takenTurns = new WeakSet<MobileChangesInitialDiff>();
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
    if (!request || !directory || switchedCommits.has(request)) return;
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
  const visible = () => props.visible !== false && !props.closing;
  const navigation = signal<Navigation>({ owner: owner(), mode: "working", route: LIST });
  const mode = () => navigation().owner === owner() ? navigation().mode : "working";
  const route = () => navigation().owner === owner() ? navigation().route : LIST;
  const unreviewed = signal(false);
  const modeOpen = signal(false);
  const configuring = signal(false);
  const reviewOpen = signal(false);
  const retry = signal(0);
  const turnRequest = signal<MobileChangesInitialDiff | null>(null);
  const working = () => model()?.working;
  const comparison = () => model()?.comparison;
  const turn = () => model()?.turn;
  const branch = () => model()?.status?.current ?? null;
  const groups = () => working()?.groups ?? [];
  const shownGroups = () => working()?.shownGroups?.(unreviewed()) ?? groups();
  const allWorkingReviewed = () => groups().length > 0 && shownGroups().length === 0;
  const comparisonData = () => mode() === "turn" ? turn() : comparison();
  const listKey = () => mode() === "working" ? `${owner()}|working` : mode() === "turn" ? `${owner()}|turn|${model()?.sessionId ?? ""}` : comparison()?.key ? `${owner()}|${comparison()?.key}` : null;
  const listReady = () => mode() === "working" || (mode() === "turn" ? turn()?.settled === true : comparison()?.files != null);
  const go = (next: ChangesRoute) => navigation.set({ ...navigation(), owner: owner(), mode: mode(), route: next });
  const changeMode = (next: ChangesMode, turnId?: string) => {
    navigation.set({ owner: owner(), mode: next, route: LIST, turnId });
    modeOpen.set(false);
    model()?.onModeChange?.(next);
  };
  const clearTurn = () => {
    turnRequest.set(null);
    model()?.onTurnRequest?.(null);
  };
  const chooseMode = (next: ChangesMode) => { clearTurn(); model()?.clearCommentTargets?.(); changeMode(next); };
  const activate = (target: string) => (model()?.onActivate ?? props.repository.activate)?.(target);
  const openWorking = (repository: string, path: string, staged: boolean) => {
    changeMode("working");
    go({ type: "diff", repository, path, staged });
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
    const register = working()?.onOpenDiffChange;
    return register?.(openWorking);
  });
  effect(() => {
    const request = props.initialDiff;
    if (!request?.path) return;
    untracked(() => {
      if (request.scope === "turn") {
        if (takenTurns.has(request)) return;
        takenTurns.add(request);
        turnRequest.set(request);
        changeMode("turn", request.turnId);
        model()?.onTurnRequest?.(request);
      } else {
        clearTurn();
        changeMode("working");
        go({ type: "diff", path: request.path, staged: request.staged });
      }
    });
  });
  effect(() => {
    const request = props.initialCommit;
    if (!request || shownCommits.has(request) || !commitRequestShown(directory(), request)) return;
    shownCommits.add(request);
    untracked(() => chooseMode("commit"));
  });
  effect(() => {
    const request = turnRequest();
    if (!request || !visible() || !turn()?.settled || !props.repository.repositoriesKnown) return;
    const requestRoot = props.rootDirectory;
    const panelSession = model()?.sessionId;
    const sourceDir = request.directory || requestRoot;
    const absolute = toAbsoluteFilePath(sourceDir, request.path);
    const match = turn()?.files.filter((file) => isSameRepoFile(absolute, sourceDir, file.path)).sort((a, b) => a.path.length - b.path.length)[0];
    if (match) {
      untracked(() => {
        turnRequest.set(null);
        go({ type: "turn", path: match.path });
      });
      return;
    }
    const current = model();
    const holder = findFileRepository(absolute, repositories());
    const controller = new AbortController();
    const valid = () => !controller.signal.aborted && untracked(() => visible() && model()?.sessionId === panelSession && props.rootDirectory === requestRoot && turnRequest() === request);
    void (async () => {
      const read = holder ? await current?.readStatus?.(holder, controller.signal).catch(() => undefined) : null;
      if (!valid()) return;
      const candidates = read && "files" in read ? read.files : [];
      const entry = candidates.filter((file) => holder && isSameRepoFile(absolute, holder, file.path)).sort((a, b) => a.path.length - b.path.length)[0];
      if (entry && holder) {
        activate(holder);
        clearTurn();
        openWorking(holder, entry.path, isStagedStatusFile(entry) && !isWorkingStatusFile(entry));
        return;
      }
      if ((!holder || read && "files" in read) && isFilePathWithinDirectory(absolute, sourceDir)) {
        await current?.openFile?.(absolute, controller.signal).catch(() => false);
      }
      if (valid()) chooseMode("working");
    })();
    return () => controller.abort();
  });
  effect(() => {
    if (visible()) return;
    untracked(() => {
      modeOpen.set(false);
      if (turnRequest()) clearTurn();
    });
  });
  effect(() => {
    if (mode() === "branch" && model()?.branchBase?.unavailable) untracked(() => chooseMode("working"));
  });
  effect(() => {
    const target = model()?.commentTarget;
    const key = comparison()?.key;
    if (visible() && target && target.sourceKey === key) untracked(() => go({ type: "comparison", path: target.path, sourceKey: target.sourceKey }));
  });
  effect(() => {
    const current = route();
    if (current.type === "comparison" && comparison()?.key !== current.sourceKey) untracked(() => go(LIST));
  });
  effect(() => {
    const entry = detailEntry();
    const read = workingRead();
    retry();
    if (!entry || !hasWorkingFile() || !visible() || !read || untracked(() => !!workingDetail()?.diff)) return;
    const controller = new AbortController();
    void read(entry, controller.signal).catch(() => undefined);
    return () => controller.abort();
  });

  const diff = signal<ComparisonDiff>({ status: "loading" });
  const full = signal<MobileDiffData | null>(null);
  const expansion = signal<Expansion | null>(null);
  effect(() => {
    const current = route();
    const source = comparison();
    retry();
    if (!visible() || current.type !== "comparison" || !source || current.sourceKey !== source.key) return;
    const controller = new AbortController();
    diff.set({ status: "loading" });
    full.set(null);
    expansion.set(null);
    void source.loadDiff(current.path, controller.signal).then((value) => {
      if (!controller.signal.aborted) diff.set(value);
    }, (failure) => {
      if (!controller.signal.aborted) diff.set({ status: "error", message: failure instanceof Error ? failure.message : t("diffView.state.failedToLoadDiff") });
    });
    return () => controller.abort();
  });
  effect(() => {
    const current = route();
    const source = comparison();
    const target = model()?.commentTarget;
    if (!visible() || current.type !== "comparison" || !source?.fullDiff || diff().status !== "ready" || full()
      || !(expansion() || (target?.needsFullContext && target.path === current.path))) return;
    const controller = new AbortController();
    void source.fullDiff(current.path, controller.signal).then((value) => {
      if (!controller.signal.aborted) full.set(value);
    }, () => { if (!controller.signal.aborted) expansion.set(null); });
    return () => controller.abort();
  });

  const modeLabel = (pick: ChangesMode) => {
    if (pick === "working") return t("mobile.nav.changes");
    if (pick === "turn") return t("diffView.scope.lastTurn");
    if (pick === "pr") return template(changeRequestCopy("session.githubIntegration.tabs.pullRequests", model()?.prTerm ?? "pullRequest"));
    return t(pick === "branch" ? "diffView.scope.branch" : "commitComparison.mode");
  };
  const activeModeLabel = () => mode() === "turn" && navigation().turnId ? t("diffView.scope.earlierTurn") : modeLabel(mode());
  const sourceLabel = () => {
    const data = model();
    if (mode() === "branch" && data?.branchBase?.base) return branchRefLabel(data.branchBase.base);
    if (mode() === "commit") return data?.commitBase?.selectedHash?.slice(0, 8);
    return mode() === "pr" && data?.prNumber ? `#${data.prNumber}` : null;
  };
  const allReviewed = () => <MobileChangesState message={t("diffView.reviewed.allReviewed")} />;
  const loading = () => <MobileChangesState loading message={t("diffView.state.loadingChanges")} />;
  const empty = () => <MobileCleanState />;
  const repoName = () => working()?.headerName ? <Text style={{ direction: "ltr" }} class="min-w-0 max-w-[40%] shrink truncate text-[13.5px] leading-[20px] text-muted-foreground">{working()?.headerName}</Text> : null;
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
          <Text class="truncate text-[12px] leading-[17px] text-muted-foreground">{branch() || directory()}</Text>
        </View>
        {repoName()}
      </View>
      <View class="min-h-0 flex-1">{body}</View>
    </View>
  );
  const failed = (error: string, onPress: () => void) => (
    <View class="h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <Text class="text-[13.5px] leading-[20px] font-semibold">{t("diffView.state.failedToLoadDiff")}</Text>
      <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{error}</Text>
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
          <Text class="text-[13.5px] leading-[20px] text-muted-foreground">{commitBase?.loading ? t("diffView.state.loadingChanges") : commitBase?.error ?? t("commitComparison.noCommits")}</Text>
          {commitBase?.error ? <Button variant="outline" size="lg" label={t("diffView.actions.retry")} onPress={commitBase.onRefresh} /> : null}
        </View>
      );
    }
    if (state?.error) return failed(state.error, () => mode() === "turn" ? turn()?.retry() : comparison()?.refresh());
    if (mode() === "turn" && !state && !data?.sessionId && !turnRequest()) return <MobileChangesState message={t("diffView.state.noLastTurnChanges")} />;
    if (!state?.files || mode() === "turn" && (!turn()?.settled || turnRequest())) return loading();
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
        {model()?.isGitRepo && model()?.commit ? (
          <View class="shrink-0 border-t border-edge-muted bg-background px-4 py-3">
            {commitSection()}
          </View>
        ) : null}
      </View>
    );
  };
  const commitSection = () => {
    const commit = model()?.commit;
    return commit ? <CommitSection {...commit} isMobile /> : null;
  };
  const comparisonSelector = () => {
    if (!visible()) return null;
    const data = model();
    if (mode() === "branch" && data?.branchBase) return <BranchComparisonSelector mobile {...data.branchBase} />;
    if (mode() === "commit" && data?.commitBase) return <CommitComparisonSelector mobile {...data.commitBase} />;
    if (mode() === "pr" && data?.pullRequestBase) return <PullRequestComparisonSelector mobile comparison={data.pullRequestBase} />;
    return null;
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
        <DropdownMenuRadioGroup value={mode() === "turn" && navigation().turnId ? "historical-turn" : mode()} onValueChange={(value) => {
          if (value === "working" || value === "turn" || value === "branch" || value === "commit" || value === "pr") chooseMode(value);
        }}>
          <DropdownMenuRadioItem testID={part(props.testID, "mode-working")} value="working" label={modeLabel("working")} class="min-h-8" />
          {mode() === "turn" && navigation().turnId ? <DropdownMenuRadioItem value="historical-turn" label={t("diffView.scope.earlierTurn")} /> : null}
          {(["turn", "branch", "commit", "pr"] as const).map((scope) =>
            scope === "branch" && !isBranchScopeAvailable(branch(), model()?.branchBase?.base ?? null) ? null : (
              <DropdownMenuRadioItem testID={part(props.testID, `mode-${scope}`)} value={scope} label={modeLabel(scope)} class="min-h-8" />
            ))}
        </DropdownMenuRadioGroup>
      </DropdownMenu>
      {repoName()}
      {(mode() === "working" ? groups().length > 0 : !!comparisonData()?.files?.length) ? <UnreviewedFilesToggle enabled={unreviewed()} onChange={unreviewed.set} /> : null}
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

  const render = () => {
    const data = model();
    const repo = props.repository;
    const current = route();
    if (!directory()) return listState(<MobileChangesState message={t("gitView.empty.selectSessionOrDirectory")} />);
    if (repo.unreadable) return listState(<GitRepositoryUnreadableState directory={repo.unreadable.directory} message={repo.unreadable.message} />);
    if (repo.rootIsGitRepo === false && data?.isGitRepo !== true && !working()?.hasRepositoryRows) {
      return listState(turnRequest() && !turn()?.error ? loading() : <NestedRepoResolutionStates root={props.rootDirectory} rootIsGitRepo={repo.rootIsGitRepo} resolvedIsGitRepo={data?.isGitRepo ?? null} nestedRepos={repo.nestedRepos} onRetryDiscovery={() => data?.onRetryDiscovery?.()} />);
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
        onToggleReviewed={entry ? () => {
          const next = working()?.toggleReviewed?.(entry);
          if (unreviewed() && next) openWorking(next.repository, next.path, next.section === "staged");
          else if (unreviewed()) go(LIST);
        } : undefined}
        onBack={() => go(LIST)} onRetry={() => retry.update((value) => value + 1)}
      />;
    }
    if (current.type === "walkthrough" && data?.walkthroughTarget) return <MobileWalkthroughScreen
      directory={directory()} target={data.walkthroughTarget} visible={visible()}
      subtitle={[working()?.headerName, activeModeLabel(), sourceLabel()].filter(Boolean).join(" · ")}
      revision={String(comparison()?.revision ?? "")} onBack={() => go(LIST)}
    />;
    if (current.type === "turn" || current.type === "comparison" && comparison()?.key === current.sourceKey) {
      const state = comparisonData();
      const comparisonDiff = diff();
      const isTurn = current.type === "turn";
      const file = state?.files?.find((item) => item.path === current.path);
      const review = () => {
        state?.toggleReview(current.path);
        if (!unreviewed()) return;
        const next = state?.files?.find((file) => file.path !== current.path && !state.reviewed.has(file.path));
        go(next ? { ...current, path: next.path } : LIST);
      };
      return <MobileDiffDetail
        path={current.path} previousPath={file?.previousPath}
        subtitle={[activeModeLabel(), sourceLabel()].filter(Boolean).join(" · ")}
        diff={isTurn ? turn()?.data.get(current.path) ?? null : full() ?? (comparisonDiff.status === "ready" ? comparisonDiff.diff : null)}
        fileExists={isTurn ? !!file : !state?.files || !!file}
        commentOrigin={isTurn ? undefined : comparison()?.commentOrigin}
        targetLine={data?.commentTarget?.path === current.path ? data.commentTarget.targetLine : null}
        onTargetReached={data?.onCommentTargetReached}
        error={isTurn ? null : comparison()?.error ?? (comparisonDiff.status === "error" ? comparisonDiff.message : null)}
        isReviewed={state?.reviewed.has(current.path)}
        onToggleReviewed={state?.files ? review : undefined}
        onBack={() => { data?.clearCommentTargets?.(); go(LIST); }}
        onRetry={() => { if (comparison()?.error) comparison()?.refresh(); retry.update((value) => value + 1); }}
        onExpandContextRequest={!isTurn && comparisonDiff.status === "ready" ? expansion.set : undefined}
        pendingContextExpansion={expansion()} contextLoading={expansion() !== null && !full()}
      />;
    }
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
  return <>{render()}</>;
}
