import * as React from "react";

import { itemDirectory } from "@/components/references/acrossRepositories";
import {
  DEFAULT_REPOSITORY_FILTER, referenceNumberLabel, referencePickerItemKey, trackerOfSource,
} from "@/components/references/referencePickerItems";
import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import {
  forgetRepositoryPullStatuses, refreshTrackerBoard, useRepositoryAcrossReferenceList, useRepositoryReadContext, useRepositoryReferenceList, useTrackerItemDetail,
} from "@/components/references/referenceSources";
import { IDLE_PULL_STATUS, useReferenceBrowser } from "@/components/references/useReferenceBrowser";
import { reviewDraftCount, useChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { useLinkRepository } from "@/components/sourceBoard/boardRepository";
import { isSameRepositoryItemLink, trackerTargetOfUrl } from "@/components/sourceBoard/openTrackerItem";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type { PullRequestStackLayer, RepositoryReference, RepositoryReferenceKind, TrackerItemSummary } from "@/lib/api/types";
import { useI18n } from "@/lib/i18n";
import { normalizeProjectPath, resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { useTrackedItems } from "@/lib/trackedItems/interest";
import { isTrackedWorkItem } from "@/lib/trackedItems/model";
import type { TrackedItem } from "@/lib/trackedItems/model";
import { useTrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";
import { resolveTrackerMappedProjectPath } from "@/lib/trackers/projectMapping";
import { openExternalUrl } from "@/lib/url";
import { useSourceBoardStore } from "@/stores/useSourceBoardStore";
import type { SourceBoardTab } from "@/stores/useSourceBoardStore";
import { isTrackerConnected, useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { NativeReferenceBrowser } from "../../ui/reference-picker-dialog";
import type { SourceBoardProps } from "../../ui/source-board-view";
import type { SourceBoardScope } from "./source-board";
import { openPullLink, useSourceItem } from "./source-item";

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
  const projectOwnsDirectory = React.useCallback((candidate: string | undefined) => {
    if (!candidate || !actionProjectEntry) return false;
    return resolveProjectForSessionDirectory(projects, worktreesByProject, candidate)?.id === actionProjectEntry.id;
  }, [actionProjectEntry, projects, worktreesByProject]);

  const { refreshRepositoryDetail, list: { retry: retryList } } = browser;
  const refreshRepositoryItem = React.useCallback(
    () => Promise.all([refreshRepositoryDetail(), retryList()]).then(() => undefined),
    [refreshRepositoryDetail, retryList],
  );
  const latestPull = repositoryReference && browser.repositoryLatestDetail.status === "ready"
    ? browser.repositoryLatestDetail.value.pull : null;
  const pullStatus = repositoryReference && previewItem?.source === "repository"
    ? browser.pullStatusOf(repositoryReference, previewItem.directory) : IDLE_PULL_STATUS;
  const pullLinks = actionProject ? {
    project: actionProject, repository: tab === "repository" ? readFolder : null, projectOwnsDirectory, currentDirectory, mobile: isMobile,
  } : undefined;
  const previewDirectory = itemDirectory(previewItem, browser.directory);
  const trackerUrls = useTrackerUrlMatcher();
  const openOnBoard = (url: string) => {
    const target = useUIStore.getState().openTrackerLinksOnBoard ? trackerTargetOfUrl(url, urls, trackerUrls) : null;
    const owner = target?.source === "repository" ? resolveProjectForSessionDirectory(projects, worktreesByProject, previewDirectory) : null;
    const board = useSourceBoardStore.getState();
    if (target?.source === "repository" && owner) board.focusRepositoryItem(owner.id, target.kind, url);
    else if (target?.source === "tracker" && isTrackerConnected(useTrackerAuthStore.getState().entries[target.provider])) {
      board.focusTrackerItem(target.provider, target.identifier, target.instance, url);
    } else void openExternalUrl(url);
  };
  const source = useSourceItem({
    item: previewItem,
    directory: previewDirectory,
    actionContext,
    project: actionProject,
    detail: browser.repositoryDetail,
    trackerDetail: browser.trackerDetail,
    trackerItem: browser.shownTrackerItem,
    pullStatus,
    revision: browser.previewRevision,
    worktreeAvailable: !readsNestedRepository,
    links: pullLinks,
    openMobileChanges,
    openLink: isMobile ? openOnBoard : undefined,
    uploads: !pinnedDiscoveryFailed,
    refresh: refreshRepositoryItem,
    refreshTracker: browser.refreshTrackerDetail,
    onTrackerChanged: () => { void retryList(); void browser.refreshTrackerDetail(); },
    onLabelsWritten: browser.labelsWritten,
    celebrate,
  });
  const { context, previewPull, openPull, writeAccess, controls } = source;
  const review = useChangeRequestReview(openPull && context && actionProject && !pinnedDiscoveryFailed ? {
    context, provider: context.provider, project: { owner: openPull.sourceRepo.owner, name: openPull.sourceRepo.repo },
    number: openPull.number, headSha: openPull.headSha, directory: context.directory ?? actionProject.path, writeAccess,
  } : null);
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
  const reviewDraft = pullLinks && previewPull && context ? { ...pullLinks, pull: previewPull, context, writeAccess } : undefined;
  const nativeBrowser = nativeReferenceBrowser(browser, focusSearch);

  return {
    scopeKey,
    tab,
    browser: nativeBrowser,
    preview: {
      ...source.preview,
      now: browser.now,
      onOpenTrackerItem: (item: TrackerItemSummary) => nativeBrowser.openItem({ source: "tracker", provider: item.provider, item }),
      onOpenStackLayer: openStackLayer,
      revisionChoice: latestPull?.revisions ? { revisions: latestPull.revisions, selected: browser.previewRevision, onSelect: browser.selectPreviewRevision } : undefined,
    },
    previewLabel: previewItem?.source === "tracker" ? previewItem.item.identifier
      : repositoryReference ? referenceNumberLabel(repositoryReference, source.previewDescriptor) : t("sourceBoard.list.choose"),
    controls: {
      ...controls,
      actions: controls.actions && {
        ...controls.actions,
        submitRequirements: latestPull?.submitRequirements,
        submitRequirementsUnreadable: Boolean(repositoryReference && browser.repositoryLatestDetail.status === "error"),
      },
      reply: controls.reply && {
        ...controls.reply,
        voteLabels: latestPull?.voteLabels,
        latestRevision: latestPull?.revisions?.at(-1)?.sha,
        onLatestRevision: browser.previewRevision === null,
      },
      startIn: tracker && actionProjectEntry ? {
        project: actionProjectEntry,
        onSelect: (projectId) => { if (trackerItemKey) setTrackerProjectChoice({ itemKey: trackerItemKey, projectId }); },
      } : undefined,
      reviewDraft: reviewDraft ? {
        ...reviewDraft, draftCount: reviewDraftCount(review), draftAuthor: review?.state?.draft?.comments[0]?.author?.login,
        openPull: (surface) => openPullLink(reviewDraft, surface, openMobileChanges),
      } : undefined,
    },
    canStartOnTop: Boolean(actionProject && repositoryReference?.linked !== true),
    pinnedDiscoveryFailed,
    retryPinnedDiscovery: pinnedLinkFolder.retry,
    refreshList,
  };
}
