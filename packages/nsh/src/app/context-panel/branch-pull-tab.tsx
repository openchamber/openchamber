import * as React from "react";

import { pullReferenceFromChangeRequest } from "@/components/references/pullReference";
import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import { forgetRepositoryPullStatus, useRepositoryHost, useRepositoryReferenceDetail } from "@/components/references/referenceSources";
import { IDLE_PULL_STATUS } from "@/components/references/useReferenceBrowser";
import { newMutationKey } from "@/components/sourceBoard/mutationKey";
import { useShowTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { deriveBaseBranch } from "@/components/views/git/baseBranch";
import { useChangeIdPreflight } from "@/components/views/git/changeIdPreflight";
import { useContributorDestinationChooser } from "@/components/views/git/contributorDestination";
import { getDetectedUpstreamContextKey, loadDetectedUpstreamRepo } from "@/components/views/git/detectedUpstreamRepo";
import { hasUnknownMutationOutcomeCode, reconcileUnknownMutationOutcome } from "@/components/views/git/sourceControlMutationOutcome";
import { useGitOperationRecovery } from "@/components/views/git/useGitOperationRecovery";
import { useBranchPullRequestBase } from "@/hooks/useBranchComparisonBase";
import { useDetectedWorktreeMetadata } from "@/hooks/useDetectedWorktreeRoot";
import { useMinuteTickerNow } from "@/hooks/useDurationTicker";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useNestedGitDirectory } from "@/hooks/useNestedGitDirectory";
import { useOpenSourceControlSettings } from "@/hooks/useOpenSourceControlSettings";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type { RepositoryChangeRequestReference, SourceControlAPI, SourceControlReadContext } from "@/lib/api/types";
import { BoundGitNetworkOperationError, GitOperationResultError, runBoundReviewPush } from "@/lib/boundGitNetworkOperation";
import { isVSCodeRuntime } from "@/lib/desktop";
import { generatePullRequestDescription, getGitLog } from "@/lib/gitApi";
import { useI18n } from "@/lib/i18n";
import { buildLinkedIssue } from "@/lib/linkedIssues";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { normalizePath } from "@/lib/pathNormalization";
import { normalizeProjectPath, resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { PendingGitOperationError } from "@/lib/source-control/git-operation-recovery";
import { useChangeRequestTerm, useSourceControlDescriptorOf, useSourceControlProvider, useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useRepositoryBinding } from "@/lib/source-control/repository-binding";
import type { ChangeRequest, Project, SourceControlIdentity } from "@/lib/source-control/types";
import { updateRepositoryItemText } from "@/components/sourceBoard/updateItemText";
import { useTrackedItems } from "@/lib/trackedItems/interest";
import { openExternalUrl } from "@/lib/url";
import { findWorktreeHoldingDirectory } from "@/lib/worktrees/worktreePaths";
import { getRootBranch } from "@/lib/worktrees/worktreeStatus";
import { getFreshestSourceControlStatusForBranch, getSourceControlStatusKey, useBranchTrackedPulls, useGitHubPrStatusStore } from "@/stores/useGitHubPrStatusStore";
import { useGitBranches, useGitStatus, useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import {
  getSourceControlAuthKey, getSourceControlReadContextAuthState, useSourceControlAuthEntry, useSourceControlAuthStore,
} from "@/stores/useSourceControlAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import * as sessionActions from "@/sync/session-actions";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessionWorktreeStore } from "@/sync/session-worktree-store";

import { t as translate } from "../../lib/i18n";
import { useGitPublishChooser } from "../../ported/components/views/git/useGitPublishChooser";
import { useHook } from "../../state/hooks/use-hook";
import { liveGroup, liveProps } from "../live-props";
import { useConfirmDialog } from "../../ui/confirm-dialog";
import type { ConfirmDialog } from "../../ui/confirm-dialog";
import { useFireworksCelebration } from "../../ui/fireworks-context";
import { PullRequestPanelContent } from "../../ui/pull-request-panel-content";
import { liveChangeRequestOf } from "../../ui/pull-request-section";
import type { PullRequestPreviewInputs, PullRequestSectionHost, PullRequestSectionProps } from "../../ui/pull-request-section";
import type { PullRequestViewProps } from "../../ui/pull-request-view";
import type { BranchPushDeps, BranchPushFailure } from "../../ui/use-branch-push";
import { useSourceItem } from "../shell/source-item";
import { NewWorktreeDialogHost } from "../worktrees/new-worktree-host";

type Branch = {
  directory: string;
  branch: string;
  baseBranch: string;
};

const ACTION_REFRESH_DELAYS_MS = [2_000, 5_000] as const;
const STALE_STATUS_MS = 60_000;
const CREATE_AS_DRAFT_KEY = "openchamber:pr-create-as-draft:v1";
const IDLE = { status: "idle" } as const;
const noAsync = async () => undefined;

const readCreateAsDraft = () => {
  try { return localStorage.getItem(CREATE_AS_DRAFT_KEY) === "true"; } catch { return false; }
};
const rememberCreateAsDraft = (draft: boolean) => {
  try { localStorage.setItem(CREATE_AS_DRAFT_KEY, String(draft)); } catch (error) { console.warn("Could not remember the draft choice:", error); }
};

function linkToCurrentSession(directory: string, changeRequest: { url: string; number: number; title: string }) {
  const { currentSessionId, getDirectoryForSession } = useSessionUIStore.getState();
  const sessionDirectory = currentSessionId ? getDirectoryForSession(currentSessionId) : null;
  if (!currentSessionId || !sessionDirectory || normalizePath(sessionDirectory) !== normalizePath(directory)) return;
  void sessionActions.setLinkedIssue(
    currentSessionId,
    sessionDirectory,
    buildLinkedIssue({ url: changeRequest.url, number: changeRequest.number, title: changeRequest.title, kind: "pull", linkedAt: Date.now() }),
    true,
  ).catch(() => undefined);
}

function useDetectedUpstream(directory: string, sourceControl: SourceControlAPI, readContext: SourceControlReadContext | null) {
  const contextKey = readContext ? getDetectedUpstreamContextKey(readContext) : null;
  const [state, setState] = React.useState<{ contextKey: string; upstream: { project: Project; branches: readonly string[] } | null } | null>(null);
  React.useEffect(() => {
    if (!directory || !readContext || !contextKey) return;
    let cancelled = false;
    void loadDetectedUpstreamRepo(sourceControl, readContext).then((result) => {
      if (!cancelled) setState({ contextKey, upstream: result.upstream ? { project: result.upstream, branches: result.branches } : null });
    }, () => undefined);
    return () => { cancelled = true; };
  }, [contextKey, directory, readContext, sourceControl]);
  return state?.contextKey === contextKey ? state.upstream : null;
}

function useCapabilityRead(sourceControl: SourceControlAPI, readContext: SourceControlReadContext | null) {
  const [reload, setReload] = React.useState(0);
  const key = readContext ? getSourceControlAuthKey(readContext) : "";
  const [state, setState] = React.useState<{ key: string; read: NonNullable<PullRequestSectionProps["capabilities"]> }>({ key: "", read: "loading" });
  React.useEffect(() => {
    if (!readContext) return;
    let cancelled = false;
    setState({ key, read: "loading" });
    void sourceControl.capabilities(readContext, readContext.directory).then(
      (capabilities) => { if (!cancelled) setState({ key, read: capabilities.changeRequests === true ? "available" : "unsupported" }); },
      () => { if (!cancelled) setState({ key, read: "error" }); },
    );
    return () => { cancelled = true; };
  }, [key, readContext, reload, sourceControl]);
  return { capabilities: state.key === key ? state.read : "loading" as const, retryCapabilities: () => setReload((value) => value + 1) };
}

function useBranchPushDeps(directory: string, branch: string, confirm: ConfirmDialog["confirm"]): BranchPushDeps {
  const { git, sourceControl } = useRuntimeAPIs();
  const contributor = useContributorDestinationChooser();
  const chooser = useGitPublishChooser({ directory, branch, chooseContributor: contributor.choose, confirm });
  const recovery = useGitOperationRecovery(directory, git, sourceControl);
  const classifyFailure = (error: Error): BranchPushFailure => {
    if (error instanceof BoundGitNetworkOperationError) {
      if (error.code === "stale-runtime") return { kind: "stale" };
      return error.code === "review-option-invalid" ? { kind: "review-option-invalid" } : { kind: "message", message: chooser.errorMessage(error) };
    }
    return error instanceof GitOperationResultError || error instanceof PendingGitOperationError
      ? { kind: "result", description: error.message || undefined } : { kind: "other" };
  };
  return {
    startOperation: recovery.start,
    preparePush: (options) => chooser.prepare("push", options),
    reviewPush: async (review, onOperation) => { await runBoundReviewPush({ directory, git, sourceControl, review, onOperation }); },
    classifyFailure,
    publishContext: chooser.context,
    onPublishSelect: chooser.settle,
    contributorCandidates: contributor.candidates,
    onContributorSelect: contributor.settle,
  };
}

function useListedPull(context: SourceControlReadContext | null, number: number | null, revision: number): RepositoryChangeRequestReference | null {
  const { sourceControl } = useRuntimeAPIs();
  const searchable = useSourceControlProvider(context?.provider).features.referenceSearch;
  const [listed, setListed] = React.useState<{ key: string; pull: RepositoryChangeRequestReference } | null>(null);
  const key = JSON.stringify([context?.provider, context?.repositoryId, context?.bindingRevision, number]);
  React.useEffect(() => {
    if (!searchable || !context || number === null) return;
    let cancelled = false;
    void sourceControl.references(context, { kind: "pull", query: `#${number}` }).then((result) => {
      if (cancelled || !result.connected) return;
      const pull = result.items.find((item): item is RepositoryChangeRequestReference => item.kind === "pull" && item.number === number);
      if (pull) setListed({ key, pull });
    }, () => undefined);
    return () => { cancelled = true; };
  }, [context, key, number, revision, searchable, sourceControl]);
  return listed?.key === key ? listed.pull : null;
}

type PreviewInputs = { preview: PullRequestPreviewInputs; listedPull: RepositoryChangeRequestReference | null };

function usePreviewInputs(input: {
  directory: string;
  context: SourceControlReadContext | null;
  changeRequest: ChangeRequest | null;
  onChanged: () => Promise<void>;
  celebrate: (volleys: number) => void;
}): PreviewInputs {
  const { directory, context, changeRequest, onChanged, celebrate } = input;
  const { sourceControl } = useRuntimeAPIs();
  const rootDirectory = useEffectiveDirectory() ?? directory;
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const projects = useProjectsStore((state) => state.projects);
  const worktreesByProject = useSessionUIStore((state) => state.availableWorktreesByProject);
  const showTrackerItem = useShowTrackerItem();
  const now = useMinuteTickerNow(changeRequest !== null);
  const number = changeRequest?.number ?? null;
  const [revision, setRevision] = React.useState(0);
  const listed = useListedPull(context, number, revision);
  const reference = React.useMemo<RepositoryChangeRequestReference | null>(() => {
    if (!changeRequest || !context) return null;
    const live = pullReferenceFromChangeRequest(changeRequest);
    return listed ? { ...live, labels: listed.labels, commentCount: listed.commentCount } : live;
  }, [changeRequest, context, listed]);
  const [revisionChoice, setRevisionChoice] = React.useState<{ number: number; sha: string } | null>(null);
  const shownRevision = revisionChoice && revisionChoice.number === number ? revisionChoice.sha : null;
  const { detail, latest, refresh: refreshRead } = useRepositoryReferenceDetail(directory, reference, true, shownRevision);
  const refreshDetail = React.useCallback(async () => {
    setRevision((value) => value + 1);
    await refreshRead();
  }, [refreshRead]);
  const refresh = React.useCallback(() => Promise.all([refreshDetail(), onChanged()]).then(() => undefined), [onChanged, refreshDetail]);
  const item = React.useMemo<ReferencePickerItem | null>(() => (reference ? { source: "repository", reference } : null), [reference]);
  const { preview, controls } = useSourceItem({
    item,
    directory,
    actionContext: context,
    project: null,
    detail,
    trackerDetail: IDLE,
    trackerItem: null,
    pullStatus: IDLE_PULL_STATUS,
    revision: shownRevision,
    worktreeAvailable: false,
    links: { project: { id: activeProjectId ?? "", path: rootDirectory }, repository: null, projectOwnsDirectory: () => true, currentDirectory: rootDirectory },
    refresh,
    refreshTracker: noAsync,
    onTrackerChanged: () => undefined,
    celebrate,
  });
  const ownProject = resolveProjectForSessionDirectory(projects, worktreesByProject, directory);
  const { actions, checks, labels, reviewers, reply, pullLinks } = controls;
  return {
    listedPull: listed,
    preview: {
      detail, latest, now, refreshDetail,
      refreshProviderReads: async () => {
        if (!reference || !context) return;
        const pull = { owner: reference.sourceRepo.owner, repo: reference.sourceRepo.repo, number: reference.number };
        await sourceControl.refreshProviderReads(context, { item: pull }).catch(() => undefined);
        forgetRepositoryPullStatus(pull);
      },
      onSelectRevision: (sha) => setRevisionChoice(sha && number !== null ? { number, sha } : null),
      saveText: async (text) => {
        if (context && reference) await updateRepositoryItemText(sourceControl, context, reference, text);
      },
      ownProject: ownProject ? { id: ownProject.id, path: normalizeProjectPath(ownProject.path) ?? ownProject.path } : null,
      onWorktreeCreated: (path) => useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: path, preserveDirectoryOverride: true }),
      linksProject: { id: activeProjectId ?? "", path: rootDirectory },
      previewHost: {
        commentAttachments: preview.commentAttachments, threadActions: preview.threadActions, commentActions: preview.commentActions,
        sourceControlProvider: preview.sourceControlProvider, repositoryReadContext: preview.repositoryReadContext, referenceLinks: preview.referenceLinks, onOpenLink: preview.onOpenLink,
        rewriteMarkdown: preview.rewriteMarkdown, reviewWrites: preview.reviewWrites, baseChange: preview.baseChange, trackerDescriptor: preview.trackerDescriptor,
        display: preview.display, onDisplayChange: preview.onDisplayChange, textDraft: preview.textDraft, onTextDraftChange: preview.onTextDraftChange,
        onOpenStackLayer: (layer) => { showTrackerItem(layer.url, directory); },
      },
      actions: actions && {
        runtime: actions.runtime, busy: actions.busy, liveMerge: actions.liveMerge, capabilities: actions.capabilities, currentSessionTitle: actions.currentSessionTitle,
      },
      links: pullLinks && { diffServing: pullLinks.diffServing, openPull: pullLinks.openPull },
      checks: checks && { descriptor: checks.descriptor, entry: checks.entry, ensure: checks.ensure, onAttachFailed: checks.onAttachFailed },
      labels: labels && { sourceControl: labels.sourceControl, descriptor: labels.descriptor, newMutationKey: labels.newMutationKey },
      reviewers: reviewers && { sourceControl: reviewers.sourceControl, descriptor: reviewers.descriptor, newMutationKey: reviewers.newMutationKey },
      reply: reply && { sourceControl: reply.sourceControl, descriptor: reply.descriptor, newMutationKey: reply.newMutationKey, commentShortcut: reply.commentShortcut },
      renderWorktreeDialog: (props) => <NewWorktreeDialogHost {...props} />,
    },
  };
}

function useBranchStatus({ directory, branch }: Branch, canShow: boolean, binding: ReturnType<typeof useRepositoryBinding>) {
  const { sourceControl } = useRuntimeAPIs();
  const authEntries = useSourceControlAuthStore((state) => state.entries);
  const store = useGitHubPrStatusStore.getState();
  const owner = React.useId();
  const runtimeKey = binding.scope.runtimeKey;
  React.useEffect(() => {
    if (!directory) return;
    const { beginActiveContextsLoad, commitActiveContexts, releaseActiveContexts } = useGitHubPrStatusStore.getState();
    const request = beginActiveContextsLoad(runtimeKey, directory, owner);
    commitActiveContexts(runtimeKey, directory, owner, request, binding.contexts.filter((context) => (
      getSourceControlReadContextAuthState(authEntries[getSourceControlAuthKey(context)], context).connected
    )));
    return () => releaseActiveContexts(runtimeKey, directory, owner);
  }, [authEntries, binding.contexts, directory, owner, runtimeKey]);

  const readContext = binding.contexts[0] ?? null;
  const authEntry = useSourceControlAuthStore((state) => (readContext ? state.entries[getSourceControlAuthKey(readContext)] : undefined));
  const { authChecked, connected } = readContext ? getSourceControlReadContextAuthState(authEntry, readContext) : { authChecked: false, connected: false };
  const statusKey = React.useMemo(() => (readContext ? getSourceControlStatusKey(readContext, branch) : ""), [branch, readContext]);
  const entry = useGitHubPrStatusStore((state) => state.entries[statusKey]);
  const followedKeys = React.useMemo(() => (statusKey ? [statusKey] : []), [statusKey]);
  useTrackedItems(useBranchTrackedPulls(followedKeys));
  const { refresh: refreshStatus } = store;
  const refresh = React.useCallback<NonNullable<PullRequestSectionHost["refresh"]>>(
    async (options) => { await refreshStatus(statusKey, options); },
    [refreshStatus, statusKey],
  );
  React.useEffect(() => {
    if (!readContext || !statusKey) return;
    const { ensureEntry, setParams } = useGitHubPrStatusStore.getState();
    ensureEntry(statusKey);
    setParams(statusKey, {
      directory, branch, remoteName: readContext.primaryRemote, canShow, identity: readContext, readContext, sourceControl, authChecked, connected,
    });
  }, [authChecked, branch, canShow, connected, directory, readContext, sourceControl, statusKey]);
  React.useEffect(() => {
    if (!readContext || !statusKey) return;
    const { startWatching, stopWatching } = useGitHubPrStatusStore.getState();
    startWatching(statusKey);
    return () => stopWatching(statusKey);
  }, [readContext, statusKey]);
  React.useEffect(() => {
    if (readContext && statusKey && connected) void refresh({ markInitialResolved: true });
  }, [connected, readContext, refresh, statusKey]);
  React.useEffect(() => {
    if (canShow && readContext && connected) void refresh({ force: true, silent: true, markInitialResolved: true });
  }, [canShow, connected, readContext, refresh]);
  React.useEffect(() => {
    const refreshWhenStale = () => {
      const current = useGitHubPrStatusStore.getState().entries[statusKey];
      if (Date.now() - (current?.lastRefreshAt ?? 0) > STALE_STATUS_MS) void refresh({ force: !current?.error, silent: true });
    };
    const onVisibility = () => { if (document.visibilityState === "visible") refreshWhenStale(); };
    window.addEventListener("focus", refreshWhenStale);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refreshWhenStale);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh, statusKey]);
  React.useEffect(() => {
    if (authChecked && !connected) void refresh({ force: true, silent: true, markInitialResolved: true });
  }, [authChecked, connected, refresh]);
  return { readContext, authChecked, connected, statusKey, entry, refresh };
}

function useCreate(directory: string, statusKey: string, refresh: NonNullable<PullRequestSectionHost["refresh"]>): Pick<PullRequestSectionHost, "create" | "onCreated"> {
  const { sourceControl } = useRuntimeAPIs();
  const runtimeKey = getRuntimeKey();
  const scope = React.useRef(statusKey);
  scope.current = statusKey;
  const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const keys = React.useRef(new Map<string, string>());
  const stopTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  React.useEffect(() => stopTimers, [statusKey, runtimeKey]);
  React.useEffect(() => {
    const held = keys.current;
    return () => held.clear();
  }, []);
  const isCurrent = () => getRuntimeKey() === runtimeKey && scope.current === statusKey;
  const quiet = { force: true, silent: true, markInitialResolved: true } as const;
  const scheduleRefresh = () => {
    stopTimers();
    timers.current = ACTION_REFRESH_DELAYS_MS.map((delay) => setTimeout(() => { if (isCurrent()) void refresh(quiet); }, delay));
  };
  return {
    create: async (request) => {
      const signature = JSON.stringify(["create", runtimeKey, request]);
      const idempotencyKey = keys.current.get(signature) ?? newMutationKey();
      keys.current.set(signature, idempotencyKey);
      try {
        const receipt = await sourceControl.changeRequestCreate({ ...request, idempotencyKey });
        keys.current.delete(signature);
        return receipt;
      } catch (caught) {
        const error = caught instanceof Error ? caught : new Error(String(caught));
        if (hasUnknownMutationOutcomeCode(error)) void reconcileUnknownMutationOutcome({ error, isCurrent, refresh: () => refresh(quiet), scheduleRefresh });
        else keys.current.delete(signature);
        throw error;
      }
    },
    onCreated: async (receipt) => {
      await refresh({ force: true });
      if (!isCurrent()) return;
      const status = useGitHubPrStatusStore.getState().entries[statusKey]?.status;
      const created = status?.changeRequest ?? status?.pr;
      if (created && created.number === receipt.target.number) linkToCurrentSession(directory, created);
      scheduleRefresh();
    },
  };
}

function useAccount(host: SourceControlIdentity | null, directory: string): PullRequestSectionProps["account"] {
  const { sourceControl } = useRuntimeAPIs();
  const scope = nodeIdOfLocation(directory) ? directory : undefined;
  const scoped = { provider: host?.provider ?? "", instance: host?.instance ?? "", directory: scope };
  const entry = useSourceControlAuthEntry(scoped);
  const descriptor = useSourceControlProvider(host?.provider);
  if (!host) return undefined;
  return {
    status: entry?.status ?? null,
    descriptor,
    onSwitchAccount: async (accountId) => {
      try {
        useSourceControlAuthStore.getState().setStatus(scoped, await sourceControl.authActivate(host, accountId, scope));
      } catch (error) {
        console.error("Failed to switch source control account:", error);
      }
    },
  };
}

function usePullSection(input: Branch & { confirm: ConfirmDialog["confirm"]; celebrate: (volleys: number) => void }): NonNullable<PullRequestViewProps["sectionProps"]> {
  const { directory, branch, baseBranch, confirm, celebrate } = input;
  const { sourceControl, git } = useRuntimeAPIs();
  const { t } = useI18n();
  const repositoryHost = useRepositoryHost(directory);
  const descriptorOf = useSourceControlDescriptorOf();
  const providersById = useSourceControlProviderRegistry((state) => state.byId);
  const openSettings = useOpenSourceControlSettings();
  const binding = useRepositoryBinding(directory, sourceControl);
  const detectedUpstream = useDetectedUpstream(directory, sourceControl, binding.contexts[0] ?? null);
  const createByPush = descriptorOf(repositoryHost?.provider).features.createByPush;
  const canShow = Boolean(directory && branch && baseBranch && (branch !== baseBranch || detectedUpstream || createByPush));
  const { readContext, authChecked, connected, statusKey, entry, refresh } = useBranchStatus({ directory, branch, baseBranch }, canShow, binding);
  const { capabilities, retryCapabilities } = useCapabilityRead(sourceControl, readContext);
  const hostAuthChecked = useSourceControlAuthStore((state) => (repositoryHost
    ? state.entries[getSourceControlAuthKey({ ...repositoryHost, directory })]?.hasChecked === true : false));

  const [range, setRange] = React.useState<{ base: string; target: string; preflight: boolean } | null>(null);
  const rangeBase = range?.base ?? "";
  const targetBase = range?.target ?? "";
  const [changeIdRevision, setChangeIdRevision] = React.useState(0);
  const changeIdPreflight = useChangeIdPreflight(directory, rangeBase, branch, range?.preflight === true, changeIdRevision);
  const [subject, setSubject] = React.useState<{ key: string; title: string } | null>(null);
  const subjectKey = JSON.stringify([directory, branch, rangeBase]);
  React.useEffect(() => {
    if (!directory || !branch || !rangeBase) return;
    let cancelled = false;
    void getGitLog(directory, { from: rangeBase, to: branch, maxCount: 2 }).then((log) => {
      const title = log.all.length === 1 ? log.all[0]?.message.trim() : "";
      if (!cancelled && title) setSubject({ key: subjectKey, title });
    }, () => undefined);
    return () => { cancelled = true; };
  }, [branch, directory, rangeBase, subjectKey]);
  const parentChangeRequest = useGitHubPrStatusStore((state) => {
    if (!readContext || !targetBase) return null;
    const parent = getFreshestSourceControlStatusForBranch(state.entries, readContext, targetBase);
    if (!parent || parent.defaultBranch === targetBase) return null;
    return parent.changeRequest?.state === "open" ? parent.changeRequest : null;
  });

  const status = connected ? entry?.status ?? null : null;
  const changeRequest = React.useMemo(() => liveChangeRequestOf(status, status?.identity ?? readContext), [readContext, status]);
  const onChanged = React.useCallback(() => refresh({ force: true, silent: true, markInitialResolved: true }), [refresh]);
  const { preview, listedPull } = usePreviewInputs({ directory, context: readContext, changeRequest: canShow ? changeRequest : null, onChanged, celebrate });
  const { addChangeIdToHead } = git;
  const creation = useCreate(directory, statusKey, refresh);
  return {
    repositoryHost,
    descriptorOf,
    descriptorRegistered: (provider) => providersById.has(provider),
    binding: { status: binding.status, error: binding.error, readContext },
    branchStatus: { status: entry?.status ?? null, error: entry?.error ?? null, isLoading: entry?.isLoading, isInitialStatusResolved: entry?.isInitialStatusResolved },
    authChecked,
    connected,
    hostAuthChecked,
    capabilities,
    detectedUpstream,
    parentChangeRequest,
    singleCommitTitle: subject?.key === subjectKey ? subject.title : null,
    changeIdPreflight,
    isVSCode: isVSCodeRuntime(),
    preferDraft: readCreateAsDraft(),
    branchPush: useBranchPushDeps(directory, branch, confirm),
    listedPull,
    preview,
    account: useAccount(repositoryHost, directory),
    host: {
      ...creation,
      retryBinding: async () => { await binding.retry(); },
      retryCapabilities,
      refresh,
      refreshProviderReads: async (identity, item) => { await sourceControl.refreshProviderReads(identity, { item }).catch(() => undefined); },
      openSettings,
      openExternal: (url) => void openExternalUrl(url),
      openWalkthrough: (target) => {
        useWalkthroughStore.getState().requestTarget(target.directory, {
          source: { kind: "pr", number: target.number, sourceRepo: target.sourceRepo },
          context: target.context,
        });
        useUIStore.getState().openContextPanelTab(target.directory, { mode: "walkthrough", targetDirectory: null });
      },
      onDraftKindChange: rememberCreateAsDraft,
      onRangeChange: (next) => setRange((held) => (
        held?.base === next.base && held.target === next.target && held.preflight === next.preflight
          ? held : { base: next.base, target: next.target, preflight: next.preflight }
      )),
      generate: async ({ directory: target, base, head, context, descriptor }) => generatePullRequestDescription(target, {
        base, head, changeRequestProvider: descriptor, context,
      }),
      addChangeId: addChangeIdToHead ? async (target, tip) => {
        try {
          await addChangeIdToHead(target, tip);
        } finally {
          setChangeIdRevision((value) => value + 1);
        }
      } : undefined,
    },
  };
}

function usePullView(confirm: ConfirmDialog["confirm"], celebrate: (volleys: number) => void): PullRequestViewProps {
  const { git, sourceControl } = useRuntimeAPIs();
  const currentDirectory = useEffectiveDirectory() ?? null;
  const { rootIsGitRepo, gitDirectory, nestedRepos, repositoryOptions, unreadable } = useNestedGitDirectory(currentDirectory, { recheckOnOpen: true });
  const status = useGitStatus(gitDirectory ?? null);
  const branches = useGitBranches(gitDirectory ?? null);
  const isGitRepo = useIsGitRepo(gitDirectory ?? null);
  const binding = useRepositoryBinding(gitDirectory, sourceControl);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const draftOpen = useSessionUIStore((state) => state.newSessionDraft?.open === true);
  const worktreeMap = useSessionUIStore((state) => state.worktreeMetadata);
  const availableWorktrees = useSessionUIStore((state) => state.availableWorktrees);
  const normalized = normalizePath(currentDirectory);
  const inferred = React.useMemo(() => (normalized
    ? findWorktreeHoldingDirectory(availableWorktrees, normalized) ?? findWorktreeHoldingDirectory(worktreeMap.values(), normalized)
    : undefined), [availableWorktrees, normalized, worktreeMap]);
  const stored = currentSessionId ? worktreeMap.get(currentSessionId) ?? inferred : draftOpen ? inferred : undefined;
  const attachment = useSessionWorktreeStore((state) => (currentSessionId ? state.getAttachment(currentSessionId) : undefined));
  const attachedRoot = attachment && !attachment.degraded && !attachment.legacy ? attachment.worktreeRoot ?? undefined : undefined;
  const worktree = useDetectedWorktreeMetadata(currentDirectory ?? undefined, stored, status?.current ?? undefined);
  React.useEffect(() => {
    if (gitDirectory) void useGitStore.getState().ensureAll(gitDirectory, git);
  }, [git, gitDirectory]);
  const [rootBranchHint, setRootBranchHint] = React.useState<string | null>(null);
  const hintRoot = attachedRoot || worktree?.projectDirectory;
  React.useEffect(() => {
    if (!hintRoot) {
      setRootBranchHint(null);
      return;
    }
    let cancelled = false;
    void getRootBranch(hintRoot).catch(() => "").then((branch) => {
      const name = branch.trim();
      if (!cancelled) setRootBranchHint(name && name !== "HEAD" ? name : null);
    });
    return () => { cancelled = true; };
  }, [hintRoot]);
  const localBranches = React.useMemo(() => (branches?.all ?? []).filter((name) => !name.startsWith("remotes/")).sort(), [branches]);
  const remoteBranches = React.useMemo(
    () => (branches?.all ?? []).filter((name) => name.startsWith("remotes/")).map((name) => name.replace(/^remotes\//, "")).sort(),
    [branches],
  );
  const branch = status?.current ?? null;
  const primaryRemote = binding.contexts[0]?.primaryRemote;
  const derivedBase = React.useMemo(() => deriveBaseBranch({
    remoteNames: new Set(primaryRemote ? [primaryRemote] : []),
    knownRemoteNames: new Set(binding.read?.repository.remotes.map((remote) => remote.name) ?? []),
    localBranches,
    worktreeCreatedFromBranch: worktree?.createdFromBranch,
    rootBranchHint,
    defaultBranch: primaryRemote ? branches?.defaultBranches?.[primaryRemote] : undefined,
    headBranch: branch,
    fallbackToConventional: false,
  }), [binding.read, branch, branches, localBranches, primaryRemote, rootBranchHint, worktree?.createdFromBranch]);
  const baseBranch = useBranchPullRequestBase(gitDirectory ?? null, branch, true, binding, branches, derivedBase);
  const changeRequestTerm = useChangeRequestTerm(useRepositoryHost(currentDirectory)?.provider);
  const sectionProps = usePullSection({ directory: gitDirectory ?? currentDirectory ?? "", branch: branch ?? "", baseBranch, confirm, celebrate });
  return {
    currentDirectory,
    gitDirectory,
    rootIsGitRepo,
    isGitRepo,
    nestedRepos,
    repositoryOptions,
    unreadable,
    status,
    baseBranch,
    remoteBranches,
    changeRequestTerm,
    ensureNestedRepos: (root, options) => void useGitStore.getState().ensureNestedRepos(root, options),
    selectNestedRepo: (root, repository) => useGitStore.getState().selectNestedRepo(root, repository),
    sectionProps,
    unreadableProps: {
      recheckRepository: async (target) => {
        await useGitStore.getState().recheckRepository(target, git);
        return !useGitStore.getState().directories.get(target)?.repoUnreadable;
      },
    },
  };
}

function livePullView(view: () => PullRequestViewProps, testID: string | undefined): PullRequestViewProps {
  const section = () => view().sectionProps ?? {};
  const preview = () => section().preview ?? {};
  const previewHost = liveProps(() => preview().previewHost ?? {});
  const actions = liveGroup(() => preview().actions);
  const links = liveGroup(() => preview().links);
  const checks = liveGroup(() => preview().checks);
  const labels = liveGroup(() => preview().labels);
  const reviewers = liveGroup(() => preview().reviewers);
  const reply = liveGroup(() => preview().reply);
  const livePreview = liveProps(() => ({
    ...preview(), previewHost, actions: actions(), links: links(), checks: checks(), labels: labels(), reviewers: reviewers(), reply: reply(),
  }));
  const account = liveGroup(() => section().account);
  const sectionProps = liveProps(() => ({ ...section(), preview: livePreview, account: account() }));
  return liveProps(() => ({ ...view(), sectionProps, testID }));
}

export function BranchPullTab(props: { directory: string; testID?: string }) {
  const { triggerFireworks } = useFireworksCelebration();
  const celebrate = (volleys: number) => triggerFireworks({ kind: "merge", volleys });
  const confirmation = useConfirmDialog({ cancel: translate("dialog.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);
  const view = livePullView(useHook(() => usePullView(confirmation.confirm, celebrate)), props.testID);
  return (
    <>
      <PullRequestPanelContent directory={props.directory} view={view} />
      {confirmation.dialog}
    </>
  );
}
