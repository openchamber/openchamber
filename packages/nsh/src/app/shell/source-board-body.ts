import * as React from "react";

import { usePendingComposerReferences } from "@/components/chat/composer/pendingComposerReferences";
import type { ComposerReferenceHandoff } from "@/components/chat/composer/pendingComposerReferences";
import { itemDirectory } from "@/components/references/acrossRepositories";
import { forgetLabelWrite } from "@/components/references/labelWrites";
import { useProjectUploadRewrite } from "@/components/references/projectUploads";
import { branchWriteAllowed } from "@/components/references/referenceControls";
import { useReferenceLinks } from "@/components/references/referenceLinks";
import {
  canChangeReferenceState, DEFAULT_REPOSITORY_FILTER, referenceNumberLabel, referencePickerItemKey, trackerOfSource,
} from "@/components/references/referencePickerItems";
import type { ReferencePickerItem, ReferencePickerSelection } from "@/components/references/referencePickerItems";
import {
  forgetRepositoryPullStatus, forgetRepositoryPullStatuses, readTrackerItemDetail, refreshTrackerBoard,
  useRepositoryAcrossReferenceList, useRepositoryReadContext, useRepositoryReferenceList, useTrackerItemDetail,
} from "@/components/references/referenceSources";
import {
  forgetReferenceTextDraft, referenceTextDraft, referenceTextDraftKey, rememberReferenceTextDraft,
} from "@/components/references/referenceTextDrafts";
import { resolveComposerReferences } from "@/components/references/resolveComposerReferences";
import { rememberTrackerReplyDraft, trackerReplyDraft } from "@/components/references/trackerReplyDrafts";
import { IDLE_PULL_STATUS, readyValue, useReferenceBrowser } from "@/components/references/useReferenceBrowser";
import { rememberReviewWriteAccess, reviewDraftCount, useChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { resolvePullLinkTarget, useLinkRepository } from "@/components/sourceBoard/boardRepository";
import { claimChangeRequestWrite, releaseChangeRequestWrite, useChangeRequestWrite } from "@/components/sourceBoard/changeRequestWrites";
import { newMutationKey } from "@/components/sourceBoard/mutationKey";
import { isSameRepositoryItemLink } from "@/components/sourceBoard/openTrackerItem";
import { usePullAttachments } from "@/components/sourceBoard/pullAttachments";
import { useThreadActions } from "@/components/sourceBoard/threadActions";
import { deleteRepositoryComment, updateRepositoryComment } from "@/components/sourceBoard/updateItemComment";
import { updateRepositoryItemText } from "@/components/sourceBoard/updateItemText";
import { readMergeMethod, rememberMergeMethod } from "@/components/views/git/mergeMethodPreference";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type {
  PullRequestStackLayer, RepositoryReference, RepositoryReferenceKind, RuntimeAPIs, SourceControlReadContext, TrackerItemSummary,
} from "@/lib/api/types";
import type { PullRequestSource } from "@/lib/diff/pullRequestDiff";
import { useI18n } from "@/lib/i18n";
import { normalizeProjectPath, resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { readSourceControlProvider, useChangeRequestDiffServing, useSourceControlProvider } from "@/lib/source-control/providers/registry";
import type { SourceControlCapabilities } from "@/lib/source-control/types";
import { formatShortcutForDisplay } from "@/lib/shortcuts";
import { useTrackedItems } from "@/lib/trackedItems/interest";
import { isTrackedWorkItem } from "@/lib/trackedItems/model";
import type { TrackedItem, TrackedThread } from "@/lib/trackedItems/model";
import { resolveTrackerMappedProjectPath } from "@/lib/trackers/projectMapping";
import { readTrackerDescriptor, useTrackerDescriptor } from "@/lib/trackers/registry";
import { openExternalUrl } from "@/lib/url";
import { getChangeRequestContextKey, useChangeRequestContextStore } from "@/stores/useChangeRequestContextStore";
import { usePullRequestSelectionStore } from "@/stores/usePullRequestSelectionStore";
import {
  selectReferencePreviewDisplay, useReferencePreviewDisplayStore, writeReferencePreviewDisplay,
} from "@/stores/useReferencePreviewDisplayStore";
import { useSourceControlAuthEntry } from "@/stores/useSourceControlAuthStore";
import { useSourceBoardStore } from "@/stores/useSourceBoardStore";
import type { SourceBoardTab } from "@/stores/useSourceBoardStore";
import { useTrackedRecords } from "@/stores/useTrackedItemsStore";
import { trackerAccountIdOn, useTrackerAuthEntry } from "@/stores/useTrackerAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import { useSessionSelector } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { SourceBoardPullLinksProps, SourceBoardRuntime } from "../../ui/source-board-actions";
import type { SourceBoardChecksDialogProps } from "../../ui/source-board-checks-dialog";
import type { NativeReferenceBrowser } from "../../ui/reference-picker-dialog";
import type { SourceBoardProps } from "../../ui/source-board-view";
import { toast } from "../../ui/toast";
import type { SourceBoardScope } from "./source-board";

type ActiveBoard = NonNullable<SourceBoardProps["active"]>;

export type SourceBoardActiveInput = {
  scope: SourceBoardScope;
  tab: SourceBoardTab;
  scopeKey: string;
  repositoryKind: RepositoryReferenceKind | undefined;
  isMobile: boolean;
  openMobileChanges?: () => void;
  onScreen: boolean;
  focusSearch: () => void;
  celebrate: (volleys: number) => void;
};

const NO_REPOSITORIES: readonly string[] = [];
const NO_FOLLOWED: TrackedItem[] = [];
const TRACKER_DRAFTS = { read: trackerReplyDraft, write: rememberTrackerReplyDraft };
const sessionTitle = (session: { title: string } | undefined) => session?.title ?? null;
const writeTextDraft: ActiveBoard["preview"]["onTextDraftChange"] = (reference, draft) => {
  const key = referenceTextDraftKey(reference);
  if (draft) rememberReferenceTextDraft(key, draft);
  else forgetReferenceTextDraft(key);
};
const notify: SourceBoardRuntime["notify"] = {
  success: (title) => toast.success(title),
  message: (title, description) => toast.message(title, { description }),
  error: (title, description) => toast.error(title, { description }),
};

export async function attachBoardReference(
  { sourceControl, trackers }: Pick<RuntimeAPIs, "sourceControl" | "trackers">,
  selection: ReferencePickerSelection,
  context: SourceControlReadContext | null,
  target: ComposerReferenceHandoff,
) {
  const { references, failures } = await resolveComposerReferences([selection], {
    sourceControl,
    context,
    readTrackerDetail: (provider, itemId, instance) => trackers
      ? readTrackerItemDetail(trackers, provider, itemId, instance)
      : Promise.reject(new Error("Trackers are not available here")),
    trackerName: (provider) => readTrackerDescriptor(provider).name,
  });
  if (references.length > 0) usePendingComposerReferences.getState().push(references, target);
  return failures[0];
}

function useCapabilities(context: SourceControlReadContext | null, sourceControl: RuntimeAPIs["sourceControl"]) {
  const [state, setState] = React.useState<{ context: SourceControlReadContext; capabilities: SourceControlCapabilities } | null>(null);
  React.useEffect(() => {
    if (!context) return;
    let cancelled = false;
    void sourceControl.capabilities(context)
      .then((capabilities) => { if (!cancelled) setState({ context, capabilities }); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [context, sourceControl]);
  return state && state.context === context ? state.capabilities : null;
}

function openPullLink(props: SourceBoardPullLinksProps, surface: "diff" | "walkthrough", openMobileChanges: (() => void) | undefined) {
  const { pull, project, repository, context, projectOwnsDirectory, currentDirectory, revision, writeAccess } = props;
  rememberReviewWriteAccess(context, { owner: pull.sourceRepo.owner, name: pull.sourceRepo.repo }, pull.number, writeAccess);
  const source: PullRequestSource = {
    kind: "pr", number: pull.number, sourceRepo: { owner: pull.sourceRepo.owner, repo: pull.sourceRepo.repo },
    ...(revision ? { revision } : {}),
    linked: context.linked,
  };
  const target = resolvePullLinkTarget({
    projectPath: project.path,
    repository,
    currentDirectory: currentDirectory ?? null,
    owned: Boolean(currentDirectory && projectOwnsDirectory(currentDirectory)),
  });
  const ui = useUIStore.getState();
  if (openMobileChanges) {
    if (target.mobileDirectory === currentDirectory) ui.closeMainSurfaces();
    else useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
    usePullRequestSelectionStore.getState().requestDiff(target.mobileRequestDirectory, source, target.mobileRepository);
    openMobileChanges();
    return;
  }
  const { panelDirectory, targetDirectory, requestDirectory } = target;
  if (currentDirectory) ui.closeMainSurfaces();
  else useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
  if (surface === "diff") {
    usePullRequestSelectionStore.getState().requestDiff(requestDirectory, source);
    ui.openContextPanelTab(panelDirectory, { mode: "diff", diffScope: "pr", targetDirectory });
  } else {
    useWalkthroughStore.getState().requestTarget(requestDirectory, { source, context });
    ui.openContextPanelTab(panelDirectory, { mode: "walkthrough", targetDirectory });
  }
}

export function nativeReferenceBrowser(browser: ReturnType<typeof useReferenceBrowser>, focusSearch?: () => void): NativeReferenceBrowser {
  const { searchRef: _searchRef, ...native } = browser;
  return {
    ...native,
    readProviderLabels: true,
    openItem: (item) => {
      browser.openItem(item);
      if (!browser.isMobile) focusSearch?.();
    },
    showItem: (key) => {
      browser.showItem(key);
      if (!browser.isMobile) focusSearch?.();
    },
    handleNavigationKey: (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return false;
      event.preventDefault();
      const { items, effectiveHighlightKey, list } = browser;
      if (items.length === 0) return true;
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const index = items.findIndex((item) => referencePickerItemKey(item) === effectiveHighlightKey);
      const next = items[Math.min(items.length - 1, Math.max(0, index + direction))];
      if (next) browser.showItem(referencePickerItemKey(next));
      if (direction === 1 && index >= items.length - 3) list.loadMore();
      return true;
    },
  };
}

export function useSourceBoardBody({
  scope, tab, scopeKey, repositoryKind, isMobile, openMobileChanges, onScreen, focusSearch, celebrate,
}: SourceBoardActiveInput): ActiveBoard {
  const { t } = useI18n();
  const { sourceControl, trackers } = useRuntimeAPIs();
  const tracker = trackerOfSource(tab);
  const { project, projects, projectRoot, directory, allRepositories, mapping, containerId } = scope;
  const repositoryDiscoveryPending = scope.repository.discoveryPending;
  const repositoryFocus = useSourceBoardStore((state) => (tab === "repository" ? state.repositoryFocus : null));
  const [pinnedLink, setPinnedLink] = React.useState<{ kind: RepositoryReferenceKind; url: string; focus?: typeof repositoryFocus } | null>(null);
  const [pinnedTracker, setPinnedTracker] = React.useState<{ id: string; instance: string; url: string } | null>(null);
  const [pinRequest, setPinRequest] = React.useState(0);
  const pinnedLinkFolder = useLinkRepository(projectRoot ?? "", pinnedLink?.url ?? "", {
    enabled: Boolean(projectRoot && pinnedLink && tab === "repository"),
  });
  const pinnedDiscoveryFailed = pinnedLink !== null && allRepositories === null && pinnedLinkFolder.status === "failed";
  const pinnedDirectory = pinnedLink && pinnedLinkFolder.status === "ready" ? pinnedLinkFolder.directory : directory;
  const pinnedSingle = useRepositoryReferenceList({
    enabled: tab === "repository" && pinnedLink !== null && allRepositories === null && pinnedLinkFolder.status === "ready",
    directory: pinnedDirectory,
    kind: pinnedLink?.kind ?? "issue",
    filter: DEFAULT_REPOSITORY_FILTER,
    query: pinnedLink?.url ?? "",
  });
  const pinnedAcross = useRepositoryAcrossReferenceList({
    enabled: tab === "repository" && pinnedLink !== null && allRepositories !== null,
    directories: allRepositories ?? NO_REPOSITORIES,
    kind: pinnedLink?.kind ?? "issue",
    filter: DEFAULT_REPOSITORY_FILTER,
    query: pinnedLink?.url ?? "",
  });
  const pinnedLookup = allRepositories ? pinnedAcross : pinnedSingle;
  const urls = useRepositoryUrlMatcher();
  const outsideDirectory = allRepositories?.[0] ?? pinnedDirectory;
  const pinnedFolderValue = useRepositoryReadContext(pinnedLink ? outsideDirectory : null);
  const pinnedFolderContext = pinnedFolderValue && pinnedFolderValue !== "missing" ? pinnedFolderValue : null;
  const pinnedHost = pinnedLink ? urls.match(pinnedLink.url) : null;
  const namesPinnedLink = (item: RepositoryReference) => pinnedLink !== null && isSameRepositoryItemLink(item.url, pinnedLink.url, urls);
  const pinnedAcrossItem = allRepositories ? pinnedAcross.items.find(namesPinnedLink) ?? null : null;
  const pinnedAskedItem = allRepositories ? pinnedAcrossItem : pinnedSingle.items.find(namesPinnedLink) ?? null;
  const asksOutside = tab === "repository" && pinnedLink !== null && (allRepositories !== null || pinnedLinkFolder.status === "ready")
    && !pinnedAskedItem
    && (pinnedLookup.status === "ready" || pinnedLookup.status === "unavailable" || (pinnedLookup.status === "error" && !pinnedLinkFolder.owned))
    && pinnedFolderContext !== null && pinnedHost?.provider === pinnedFolderContext.provider && pinnedHost.instance === pinnedFolderContext.instance;
  const pinnedOutside = useRepositoryReferenceList({
    enabled: asksOutside,
    directory: outsideDirectory,
    kind: pinnedLink?.kind ?? "issue",
    filter: DEFAULT_REPOSITORY_FILTER,
    query: pinnedLink?.url ?? "",
    linked: true,
  });
  const pinnedOutsideItem = asksOutside ? pinnedOutside.items.find(namesPinnedLink) ?? null : null;
  const { detail: pinnedTrackerDetail, followed: pinnedTrackerFollowed } = useTrackerItemDetail(
    tracker && pinnedTracker ? { provider: tracker, id: pinnedTracker.id, identifier: pinnedTracker.id, instance: pinnedTracker.instance } : null,
    true,
  );
  const pinnedReference = tab === "repository" ? pinnedAskedItem ?? pinnedOutsideItem : null;
  const pinnedFolder = pinnedOutsideItem ? outsideDirectory : allRepositories ? pinnedAcrossItem?.directory : pinnedDirectory;
  const pinnedTrackerItem = tracker && pinnedTrackerDetail.status === "ready" ? pinnedTrackerDetail.value : null;
  const pinnedItem = React.useMemo<ReferencePickerItem | null>(() => {
    if (pinnedReference) return { source: "repository", reference: pinnedReference, directory: pinnedFolder ?? undefined };
    if (pinnedTrackerItem) return { source: "tracker", provider: pinnedTrackerItem.provider, item: pinnedTrackerItem };
    return null;
  }, [pinnedFolder, pinnedTrackerItem, pinnedReference]);
  const browser = useReferenceBrowser({
    source: tab,
    directory: tracker ? null : directory,
    directories: tracker ? null : allRepositories,
    isMobile,
    trackerContainerId: containerId,
    initialGitHubKind: repositoryKind,
    pinnedItem,
    onScreen,
    crossReferences: true,
  });
  const pinnedLinkFollowed = pinnedOutsideItem ? pinnedOutside.followed : pinnedLookup.followed;
  const pinnedFollowed = React.useMemo(() => (pinnedItem?.source === "tracker"
    ? pinnedTrackerFollowed
    : pinnedLinkFollowed.filter((item) => !isTrackedWorkItem(item) && item.number === pinnedReference?.number)
  ), [pinnedItem, pinnedTrackerFollowed, pinnedLinkFollowed, pinnedReference]);
  useTrackedItems(onScreen && pinnedItem ? pinnedFollowed : NO_FOLLOWED);

  const { previewItem, setQuery, selectRepositoryKind, showItem } = browser;
  const shownPinRequestRef = React.useRef(0);
  const trackerFocus = useSourceBoardStore((state) => (
    tracker && state.trackerFocus?.provider === tracker ? state.trackerFocus : null
  ));
  React.useEffect(() => {
    if (!trackerFocus) return;
    setPinRequest((request) => request + 1);
    setQuery("");
    setPinnedTracker({ id: trackerFocus.identifier, instance: trackerFocus.instance, url: trackerFocus.url });
    useSourceBoardStore.getState().clearTrackerFocus();
  }, [trackerFocus, setQuery]);
  const takenRepositoryFocusRef = React.useRef<typeof repositoryFocus>(null);
  React.useEffect(() => {
    if (!repositoryFocus || takenRepositoryFocusRef.current === repositoryFocus) return;
    takenRepositoryFocusRef.current = repositoryFocus;
    setPinRequest((request) => request + 1);
    selectRepositoryKind(repositoryFocus.kind);
    setQuery("");
    setPinnedLink({ kind: repositoryFocus.kind, url: repositoryFocus.query, focus: repositoryFocus });
  }, [repositoryFocus, selectRepositoryKind, setQuery]);
  React.useEffect(() => {
    if (!pinnedItem) return;
    if (shownPinRequestRef.current !== pinRequest) {
      shownPinRequestRef.current = pinRequest;
      showItem(referencePickerItemKey(pinnedItem));
      if (!isMobile) focusSearch();
    }
    const focus = useSourceBoardStore.getState().repositoryFocus;
    if (!repositoryDiscoveryPending && pinnedLink?.focus && focus === pinnedLink.focus) useSourceBoardStore.getState().clearRepositoryFocus();
  }, [focusSearch, isMobile, pinRequest, pinnedItem, pinnedLink, repositoryDiscoveryPending, showItem]);
  const pinnedLinkStatus = asksOutside ? pinnedOutside.status : pinnedLookup.status;
  React.useEffect(() => {
    if (allRepositories === null && pinnedLinkFolder.status !== "ready") return;
    if (!pinnedLink || pinnedLinkStatus === "loading" || pinnedReference) return;
    void openExternalUrl(pinnedLink.url);
    const focus = useSourceBoardStore.getState().repositoryFocus;
    if (pinnedLink.focus && focus === pinnedLink.focus) useSourceBoardStore.getState().clearRepositoryFocus();
    setPinnedLink(null);
  }, [allRepositories, pinnedLink, pinnedLinkFolder.status, pinnedLinkStatus, pinnedReference]);
  const pinnedTrackerStatus = pinnedTrackerDetail.status;
  React.useEffect(() => {
    if (!pinnedTracker || pinnedTrackerStatus !== "error") return;
    setQuery(pinnedTracker.url);
    setPinnedTracker(null);
  }, [pinnedTracker, pinnedTrackerStatus, setQuery]);

  const currentDirectory = useEffectiveDirectory();
  const worktreesByProject = useSessionUIStore((state) => state.availableWorktreesByProject);
  const openStackLayer = React.useCallback((layer: PullRequestStackLayer) => {
    setPinRequest((request) => request + 1);
    setPinnedLink({ kind: "pull", url: layer.url });
  }, []);
  const [trackerProjectChoice, setTrackerProjectChoice] = React.useState<{ itemKey: string; projectId: string } | null>(null);
  const trackerItemKey = previewItem?.source === "tracker" ? referencePickerItemKey(previewItem) : null;
  const trackerProjectOverride = trackerProjectChoice && trackerProjectChoice.itemKey === trackerItemKey ? trackerProjectChoice.projectId : null;
  const mappedPath = previewItem?.source === "tracker" ? resolveTrackerMappedProjectPath(mapping, (browser.shownTrackerItem ?? previewItem.item).container) : null;
  const mappedProject = mappedPath ? projects.find((entry) => normalizeProjectPath(entry.path) === normalizeProjectPath(mappedPath)) ?? null : null;
  const actionProjectEntry = tracker ? projects.find((entry) => entry.id === trackerProjectOverride) ?? mappedProject ?? project : project;
  const actionPath = actionProjectEntry ? normalizeProjectPath(actionProjectEntry.path) : null;
  const actionProject = actionProjectEntry && actionPath ? { id: actionProjectEntry.id, path: actionPath } : null;
  const readFolder = tracker ? actionProject?.path ?? null : itemDirectory(previewItem, directory);
  const readsNestedRepository = tab === "repository"
    && (allRepositories !== null || (actionPath !== null && readFolder !== null && readFolder !== actionPath));
  const actionContext = useRepositoryReadContext(readFolder);
  const boundContext = actionContext && actionContext !== "missing" ? actionContext : null;
  const repositoryReference = previewItem?.source === "repository" ? previewItem.reference : null;
  const previewLinked = repositoryReference?.linked === true;
  const readContext = React.useMemo(() => (boundContext && previewLinked ? { ...boundContext, linked: true as const } : boundContext), [boundContext, previewLinked]);
  const context = previewLinked ? null : boundContext;
  const projectOwnsDirectory = React.useCallback((candidate: string | undefined) => {
    if (!candidate || !actionProjectEntry) return false;
    return resolveProjectForSessionDirectory(projects, worktreesByProject, candidate)?.id === actionProjectEntry.id;
  }, [actionProjectEntry, projects, worktreesByProject]);

  const previewDescriptor = useSourceControlProvider(repositoryReference?.provider);
  const trackerStatusDescriptor = useTrackerDescriptor(browser.shownTrackerItem?.provider);
  const trackerReplyItem = previewItem?.source === "tracker" ? browser.shownTrackerItem ?? previewItem.item : null;
  const trackerReplyAccount = trackerAccountIdOn(useTrackerAuthEntry(trackerReplyItem?.provider), trackerReplyItem?.instance);
  const previewDirectory = itemDirectory(previewItem, browser.directory);
  const rewriteMarkdown = useProjectUploadRewrite(previewDirectory, pinnedDiscoveryFailed ? null : repositoryReference);
  const referenceLinks = useReferenceLinks(previewDirectory, repositoryReference);
  const newestFirst = useReferencePreviewDisplayStore((state) => selectReferencePreviewDisplay(state).referencePreviewNewestFirst);
  const collapseDescription = useReferencePreviewDisplayStore((state) => selectReferencePreviewDisplay(state).referencePreviewCollapseDescription);
  const { refreshRepositoryDetail, list: { retry: retryList } } = browser;
  const refreshRepositoryItem = React.useCallback(
    () => Promise.all([refreshRepositoryDetail(), retryList()]).then(() => undefined),
    [refreshRepositoryDetail, retryList],
  );
  const latestPull = repositoryReference && browser.repositoryLatestDetail.status === "ready"
    ? browser.repositoryLatestDetail.value.pull : null;
  const previewPull = repositoryReference?.kind === "pull" ? repositoryReference : null;
  const openPull = previewPull?.state === "open" ? previewPull : null;
  const pullStatus = repositoryReference && previewItem?.source === "repository"
    ? browser.pullStatusOf(repositoryReference, previewItem.directory) : IDLE_PULL_STATUS;
  const writeAccess = readyValue(browser.repositoryDetail)?.writeAccess;
  const busy = useChangeRequestWrite(previewPull);
  const trackedPulls = React.useMemo<TrackedThread<"pull">[]>(() => openPull && context ? [{
    provider: context.provider, instance: context.instance, accountId: context.accountId,
    kind: "pull", owner: openPull.sourceRepo.owner, repo: openPull.sourceRepo.repo, number: openPull.number,
  }] : [], [context, openPull]);
  const [liveRecord] = useTrackedRecords(trackedPulls);
  const capabilities = useCapabilities(openPull && !pinnedDiscoveryFailed ? context : null, sourceControl);
  const currentSessionId = useSessionUIStore((state) => (state.newSessionDraft?.open ? null : state.currentSessionId));
  const currentSessionDirectory = currentSessionId ? useSessionUIStore.getState().getDirectoryForSession(currentSessionId) ?? undefined : undefined;
  const currentSessionTitle = useSessionSelector(currentSessionId, currentSessionDirectory, sessionTitle);
  const runtime: SourceBoardRuntime = {
    sourceControl, descriptor: readSourceControlProvider, notify, newMutationKey, forgetLabelWrite,
    claimWrite: claimChangeRequestWrite, releaseWrite: releaseChangeRequestWrite, readMergeMethod, rememberMergeMethod, celebrate,
    attachToComposer: (selection, target) => {
      void attachBoardReference({ sourceControl, trackers }, selection, readContext, target).then((failure) => {
        if (failure) toast.error(t("sourceBoard.error.attachFailed", { item: failure.label }), { description: failure.error });
      });
    },
  };
  const attachments = usePullAttachments(repositoryReference);
  const checksKey = previewPull && readContext ? getChangeRequestContextKey(readContext, previewPull.number, {
    owner: previewPull.sourceRepo.owner, name: previewPull.sourceRepo.repo,
  }) : null;
  const checksEntry = useChangeRequestContextStore((state) => checksKey ? state.entries[checksKey] : undefined);
  const ensureChecks = React.useCallback<NonNullable<SourceBoardChecksDialogProps["ensure"]>>(
    async (target, number, request) => { await useChangeRequestContextStore.getState().ensure(sourceControl, target, number, request); },
    [sourceControl],
  );
  const review = useChangeRequestReview(openPull && context && actionProject && !pinnedDiscoveryFailed ? {
    context, provider: context.provider, project: { owner: openPull.sourceRepo.owner, name: openPull.sourceRepo.repo },
    number: openPull.number, headSha: openPull.headSha, directory: context.directory ?? actionProject.path, writeAccess,
  } : null);
  const diffServing = useChangeRequestDiffServing(readContext?.provider);
  const pullLinkProps = previewPull && actionProject && readContext ? {
    pull: previewPull, project: actionProject, repository: tab === "repository" ? readFolder : null,
    context: readContext, projectOwnsDirectory, currentDirectory, writeAccess, mobile: isMobile,
  } : undefined;
  const reviewDraftProps = pullLinkProps && context ? { ...pullLinkProps, context } : undefined;

  const writableReference = repositoryReference && context ? { context, reference: repositoryReference } : null;
  const saveText: ActiveBoard["preview"]["onSaveText"] = writableReference ? async (input) => {
    await updateRepositoryItemText(sourceControl, writableReference.context, writableReference.reference, input);
    await refreshRepositoryItem();
  } : undefined;
  const threadActions = useThreadActions(repositoryReference, context, refreshRepositoryItem);
  const reviewAuthEntry = useSourceControlAuthEntry(threadActions?.reviews?.context ?? { provider: repositoryReference?.provider ?? "", instance: "" });
  const commentActions: ActiveBoard["preview"]["commentActions"] = writableReference && !previewLinked ? {
    update: async (comment, body) => {
      if (!comment.id) return;
      await updateRepositoryComment(sourceControl, writableReference.context, writableReference.reference, { id: comment.id }, body);
      await refreshRepositoryItem();
    },
    remove: async (comment) => {
      if (!comment.id) return;
      await deleteRepositoryComment(sourceControl, writableReference.context, writableReference.reference, { id: comment.id });
      await refreshRepositoryItem();
    },
  } : undefined;
  const refreshFromHost = async () => {
    if (context && repositoryReference) {
      const { sourceRepo, number } = repositoryReference;
      const item = { owner: sourceRepo.owner, repo: sourceRepo.repo, number };
      await sourceControl.refreshProviderReads(context, { item }).catch(() => undefined);
      forgetRepositoryPullStatus(item);
    }
    await refreshRepositoryItem();
  };
  const listContextValue = useRepositoryReadContext(tracker ? null : allRepositories?.[0] ?? directory);
  const listContext = listContextValue && listContextValue !== "missing" ? listContextValue : null;
  const refreshList = async () => {
    if (tracker) {
      await refreshTrackerBoard(trackers, tracker);
    } else {
      if (listContext) await sourceControl.refreshProviderReads(listContext, { lists: true }).catch(() => undefined);
      forgetRepositoryPullStatuses();
    }
    await retryList();
  };
  const editorAPI = { sourceControl, descriptor: previewDescriptor, newMutationKey };
  const controls: NonNullable<ActiveBoard["controls"]> = {
    actions: previewItem ? {
      item: previewItem,
      project: actionProject,
      context: readContext,
      onChanged: refreshRepositoryItem,
      branchWriteAccess: branchWriteAllowed(browser.repositoryDetail),
      worktreeAvailable: !readsNestedRepository && !previewLinked,
      stack: repositoryReference && browser.repositoryDetail.status === "ready" ? browser.repositoryDetail.value.pull?.stack ?? null : null,
      submitRequirements: latestPull?.submitRequirements,
      submitRequirementsUnreadable: Boolean(repositoryReference && browser.repositoryLatestDetail.status === "error"),
      mergeable: previewPull ? readyValue(pullStatus)?.mergeable ?? null : null,
      runtime, busy: openPull ? busy : null, liveMerge: liveRecord?.type === "pull" ? liveRecord.state : null, capabilities, currentSessionTitle,
    } : undefined,
    startIn: tracker && actionProjectEntry ? {
      project: actionProjectEntry,
      onSelect: (projectId) => { if (trackerItemKey) setTrackerProjectChoice({ itemKey: trackerItemKey, projectId }); },
    } : undefined,
    checks: previewPull && readContext ? {
      pull: previewPull, context: readContext, onAttachFailed: attachments.attachFailedChecks,
      descriptor: previewDescriptor,
      entry: checksEntry ? { ...checksEntry, result: checksEntry.result ? { ci: checksEntry.result.ci ?? null } : null } : undefined,
      ensure: ensureChecks,
    } : undefined,
    trackerStatus: browser.shownTrackerItem ? {
      item: browser.shownTrackerItem, tracker: trackers, stateUpdate: trackerStatusDescriptor.capabilities.stateUpdate,
      onChanged: () => { void browser.list.retry(); void browser.refreshTrackerDetail(); },
    } : undefined,
    stateMenu: previewItem?.source === "repository" && context && canChangeReferenceState(previewItem.reference, browser.repositoryDetail)
      ? { item: previewItem, context, writeAccess, onChanged: refreshRepositoryItem, runtime, capabilities } : undefined,
    labels: repositoryReference && context
      ? { ...editorAPI, reference: repositoryReference, context, onWritten: browser.labelsWritten, onChanged: refreshRepositoryItem } : undefined,
    assignees: repositoryReference?.kind === "issue" && !previewLinked && context
      ? { ...editorAPI, issue: repositoryReference, detail: browser.repositoryDetail, writeAccess, context, onChanged: refreshRepositoryItem } : undefined,
    reviewers: previewPull && context
      ? { ...editorAPI, pull: previewPull, detail: browser.repositoryDetail, context, onChanged: refreshRepositoryItem } : undefined,
    reviewDraft: reviewDraftProps ? {
      ...reviewDraftProps, draftCount: reviewDraftCount(review), draftAuthor: review?.state?.draft?.comments[0]?.author?.login,
      openPull: (surface) => openPullLink(reviewDraftProps, surface, openMobileChanges),
    } : undefined,
    trackerReply: trackerReplyItem ? {
      item: trackerReplyItem, descriptor: browser.trackerDescriptor, onRefresh: browser.refreshTrackerDetail,
      account: trackerReplyAccount, drafts: TRACKER_DRAFTS, commentCreate: trackers?.commentCreate,
    } : undefined,
    reply: repositoryReference && context ? {
      ...editorAPI, reference: repositoryReference, context, onRefresh: refreshRepositoryItem,
      voteLabels: latestPull?.voteLabels, latestRevision: latestPull?.revisions?.at(-1)?.sha,
      onLatestRevision: browser.previewRevision === null, commentShortcut: formatShortcutForDisplay("mod+enter"),
    } : undefined,
    pullLinks: pullLinkProps ? {
      ...pullLinkProps, revision: browser.previewRevision, diffServing,
      openPull: (surface) => openPullLink({ ...pullLinkProps, revision: browser.previewRevision }, surface, openMobileChanges),
    } : undefined,
  };
  const nativeBrowser = nativeReferenceBrowser(browser, focusSearch);

  return {
    scopeKey,
    tab,
    browser: nativeBrowser,
    preview: {
      item: previewItem,
      directory: previewDirectory,
      pullStatus,
      trackerDetail: browser.trackerDetail,
      repositoryDetail: browser.repositoryDetail,
      now: browser.now,
      onOpenTrackerItem: (item: TrackerItemSummary) => nativeBrowser.openItem({ source: "tracker", provider: item.provider, item }),
      onOpenStackLayer: openStackLayer,
      revisionChoice: latestPull?.revisions ? { revisions: latestPull.revisions, selected: browser.previewRevision, onSelect: browser.selectPreviewRevision } : undefined,
      onRefresh: previewItem?.source === "tracker" ? browser.refreshTrackerDetail : repositoryReference && readContext ? refreshFromHost : undefined,
      onSaveText: saveText,
      threadActions,
      reviewWrites: {
        sourceControlProvider: previewDescriptor,
        sourceControlAuthEntry: reviewAuthEntry,
        changeRequestDismissReview: sourceControl.changeRequestDismissReview,
        newMutationKey,
      },
      baseChange: previewPull ? {
        readContext: actionContext,
        baseWrites: {
          sourceControl, write: busy, claimWrite: claimChangeRequestWrite, releaseWrite: releaseChangeRequestWrite, newMutationKey,
        },
      } : undefined,
      commentActions,
      commentAttachments: repositoryReference ? { onAttach: attachments.attachComment, onAttachAll: attachments.attachComments } : undefined,
      sourceControlProvider: readSourceControlProvider,
      trackerDescriptor: readTrackerDescriptor,
      repositoryReadContext: repositoryReference ? actionContext : null,
      referenceLinks,
      rewriteMarkdown: rewriteMarkdown ?? undefined,
      display: { newestFirst, collapseDescription },
      onDisplayChange: (display) => writeReferencePreviewDisplay({
        referencePreviewNewestFirst: display.newestFirst,
        referencePreviewCollapseDescription: display.collapseDescription,
      }),
      textDraft: repositoryReference ? referenceTextDraft(referenceTextDraftKey(repositoryReference)) : undefined,
      onTextDraftChange: writeTextDraft,
    },
    previewLabel: previewItem?.source === "tracker" ? previewItem.item.identifier
      : repositoryReference ? referenceNumberLabel(repositoryReference, previewDescriptor) : t("sourceBoard.list.choose"),
    controls,
    canStartOnTop: Boolean(actionProject && !previewLinked),
    pinnedDiscoveryFailed,
    retryPinnedDiscovery: pinnedLinkFolder.retry,
    refreshList,
  };
}
