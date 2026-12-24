import React from "react";

import type { SourceControlReadContext } from "@/lib/api/types";
import { limitSourceControlDiscoveryCandidates, readWithConcurrency, RELAY_BINDING_READ_CONCURRENCY, sourceControlDiscoverySignature } from "@/components/session/sidebar/sourceControlDiscovery";
import { reconcileRegisteredContextDirectories, type RegisteredContextDirectories } from "@/components/session/sidebar/list/registeredContextDirectories";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { runBackgroundNetworkTask } from "@/lib/background-network";
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { isRelayModeActive } from "@/lib/relay/runtime-tunnel";
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch";
import { repositoryBindingOwner } from "@/lib/source-control/repository-binding";
import { useTrackedItems } from "@/lib/trackedItems/interest";
import type { TrackedItem } from "@/lib/trackedItems/model";
import {
  getActiveSourceControlStatusKeys,
  getSourceControlStatusKey,
  useBranchTrackedPulls,
  useGitHubPrStatusStore,
} from "@/stores/useGitHubPrStatusStore";
import {
  getSourceControlAuthKey,
  getSourceControlReadContextAuthState,
  useSourceControlAuthStore,
} from "@/stores/useSourceControlAuthStore";

const SIDEBAR_MISSING_CHANGE_REQUEST_RETURN_MS = 60_000;

export type ShownReferences = {
  branches: ReadonlyArray<{ directory: string; branch: string }>;
  items: readonly TrackedItem[];
};

export function useShownReferences({ branches, items }: ShownReferences): void {
  const { sourceControl } = useRuntimeAPIs();
  const ensurePrStatusEntry = useGitHubPrStatusStore((state) => state.ensureEntry);
  const setPrStatusParams = useGitHubPrStatusStore((state) => state.setParams);
  const refreshPrStatusTargets = useGitHubPrStatusStore((state) => state.refreshTargets);
  const clearDirectoryStatus = useGitHubPrStatusStore((state) => state.clearDirectoryStatus);
  const beginActiveSourceControlContextsLoad = useGitHubPrStatusStore((state) => state.beginActiveContextsLoad);
  const commitActiveSourceControlContexts = useGitHubPrStatusStore((state) => state.commitActiveContexts);
  const releaseActiveSourceControlContexts = useGitHubPrStatusStore((state) => state.releaseActiveContexts);
  const sourceControlContextsOwnerId = React.useId();
  const retriedMissingChangeRequestKeysRef = React.useRef<Set<string>>(new Set());
  const registeredContextDirectoriesRef = React.useRef<RegisteredContextDirectories>(new Map());
  const discoveryCandidatesRef = React.useRef<{ signature: string; candidates: Array<{ directory: string; branch: string }> } | null>(null);
  const discoveryCandidates = React.useMemo(() => {
    const candidates = limitSourceControlDiscoveryCandidates(branches);
    const signature = sourceControlDiscoverySignature(candidates);
    if (discoveryCandidatesRef.current?.signature !== signature) {
      discoveryCandidatesRef.current = { signature, candidates };
    }
    return discoveryCandidatesRef.current.candidates;
  }, [branches]);
  React.useEffect(() => {
    const candidates = discoveryCandidates;
    const discoveryRuntimeKey = getRuntimeKey();
    const isCurrent = captureRuntimeInstance();
    const candidateDirectories = new Set(candidates.map((candidate) => candidate.directory));
    reconcileRegisteredContextDirectories(
      registeredContextDirectoriesRef.current,
      discoveryRuntimeKey,
      candidateDirectories,
      (runtimeKey, directory) => releaseActiveSourceControlContexts(runtimeKey, directory, sourceControlContextsOwnerId),
    );
    if (candidates.length === 0) return;

    let cancelled = false;
    const discover = async (changedDirectory?: string, retryAfterMs = SIDEBAR_MISSING_CHANGE_REQUEST_RETURN_MS) => {
      if (cancelled || !isCurrent()) return;
      const now = Date.now();
      const contextsByDirectory = new Map<string, Promise<SourceControlReadContext[] | null>>();
      const readBinding = (directory: string) => repositoryBindingOwner.read(repositoryBindingOwner.scope(directory), sourceControl);
      const relayBindings = isRelayModeActive()
        ? runBackgroundNetworkTask(() => readWithConcurrency(
          candidates.filter((candidate) => !changedDirectory || candidate.directory === changedDirectory).map((candidate) => candidate.directory),
          RELAY_BINDING_READ_CONCURRENCY,
          readBinding,
        ))
        : null;
      const loadContexts = (directory: string): Promise<SourceControlReadContext[] | null> => {
        const pending = contextsByDirectory.get(directory);
        if (pending) return pending;
        const contextRequestId = beginActiveSourceControlContextsLoad(
          discoveryRuntimeKey,
          directory,
          sourceControlContextsOwnerId,
        );
        const loading = (relayBindings
          ? relayBindings.then(() => readBinding(directory))
          : runBackgroundNetworkTask(() => readBinding(directory))
        ).then((load) => {
          if (!load || cancelled || !isCurrent()) return null;
          const primaryContext = load.contexts[0];
          const contexts = primaryContext && getSourceControlReadContextAuthState(
            useSourceControlAuthStore.getState().entries[getSourceControlAuthKey(primaryContext)],
            primaryContext,
          ).connected ? [primaryContext] : [];
          const accepted = commitActiveSourceControlContexts(
            discoveryRuntimeKey,
            directory,
            sourceControlContextsOwnerId,
            contextRequestId,
            contexts,
          );
          if (!accepted) return null;
          if (contexts.length === 0) clearDirectoryStatus(directory);
          return contexts;
        });
        contextsByDirectory.set(directory, loading);
        return loading;
      };
      const resolvedTargets = await Promise.all(candidates
        .filter((candidate) => !changedDirectory || candidate.directory === changedDirectory)
        .map(async (candidate) => {
          const contexts = await loadContexts(candidate.directory);
          return (contexts ?? []).map((context) => ({ ...candidate, context }));
        }));

      if (cancelled || !isCurrent()) return;

      type DiscoveryTarget = { context: SourceControlReadContext; branch: string };
      const targetsByKey = new Map<string, DiscoveryTarget>();
      const activeTargetsByKey = new Map<string, DiscoveryTarget>();
      for (const target of resolvedTargets.flat()) {
        const key = getSourceControlStatusKey(target.context, target.branch);
        activeTargetsByKey.set(key, { context: target.context, branch: target.branch });
        const entry = useGitHubPrStatusStore.getState().entries[key];
        const changeRequest = entry?.status?.changeRequest ?? entry?.status?.pr;
        const changeRequestState = changeRequest?.state;
        const isTerminalChangeRequest = changeRequestState === "closed" || changeRequestState === "merged";
        const hasLiveChangeRequest = Boolean(changeRequest) && !isTerminalChangeRequest;
        const lastCheckedAt = Math.max(entry?.lastRefreshAt ?? 0, entry?.lastDiscoveryPollAt ?? 0);
        const shouldRetryMissingChangeRequest = Boolean(
          entry?.isInitialStatusResolved
          && !hasLiveChangeRequest
          && (
            !retriedMissingChangeRequestKeysRef.current.has(key)
            || now - lastCheckedAt >= retryAfterMs
          ),
        );
        if (!entry || !entry.isInitialStatusResolved || shouldRetryMissingChangeRequest) {
          if (shouldRetryMissingChangeRequest) retriedMissingChangeRequestKeysRef.current.add(key);
          if (!targetsByKey.has(key)) targetsByKey.set(key, { context: target.context, branch: target.branch });
        }
      }

      activeTargetsByKey.forEach((target, key) => {
        ensurePrStatusEntry(key);
        setPrStatusParams(key, {
          directory: target.context.directory,
          branch: target.branch,
          remoteName: target.context.primaryRemote,
          canShow: true,
          identity: target.context,
          readContext: target.context,
          sourceControl,
          authChecked: true,
          connected: true,
        });
      });

      if (targetsByKey.size === 0) return;

      await refreshPrStatusTargets([...targetsByKey.values()], { silent: true, markInitialResolved: true });
    };

    const bindingScopes = [...new Set(candidates.map((candidate) => candidate.directory))]
      .map((directory) => repositoryBindingOwner.scope(directory));
    const releases = bindingScopes.map((scope) => {
      let previous = repositoryBindingOwner.snapshot(scope);
      return repositoryBindingOwner.subscribe(scope, () => {
        const next = repositoryBindingOwner.snapshot(scope);
        const changed = previous.read !== null && previous !== next;
        previous = next;
        if (changed && !cancelled) void discover(scope.directory);
      });
    });
    const releaseAuth = useSourceControlAuthStore.subscribe((next, previous) => {
      if (cancelled || discoveryRuntimeKey !== getRuntimeKey() || next.entries === previous.entries) return;
      for (const scope of bindingScopes) {
        const context = repositoryBindingOwner.snapshot(scope).contexts[0];
        if (!context) continue;
        const key = getSourceControlAuthKey(context);
        if (next.entries[key] !== previous.entries[key]) void discover(scope.directory);
      }
    });
    void discover();
    const releaseActivity = subscribeOpenchamberEvents((event) => {
      if (!cancelled && event.type === "source-control-activity" && candidateDirectories.has(event.directory)) {
        void discover(event.directory, 0);
      }
    });
    const onReturn = () => {
      if (!cancelled && document.visibilityState === "visible") void discover();
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      cancelled = true;
      releaseAuth();
      releases.forEach((release) => release());
      releaseActivity();
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [
    beginActiveSourceControlContextsLoad,
    clearDirectoryStatus,
    commitActiveSourceControlContexts,
    discoveryCandidates,
    ensurePrStatusEntry,
    refreshPrStatusTargets,
    releaseActiveSourceControlContexts,
    setPrStatusParams,
    sourceControl,
    sourceControlContextsOwnerId,
  ]);
  React.useEffect(() => () => reconcileRegisteredContextDirectories(
    registeredContextDirectoriesRef.current,
    getRuntimeKey(),
    new Set(),
    (runtimeKey, directory) => releaseActiveSourceControlContexts(runtimeKey, directory, sourceControlContextsOwnerId),
  ), [releaseActiveSourceControlContexts, sourceControlContextsOwnerId]);
  const shownPrKeySignature = useGitHubPrStatusStore((state) => getActiveSourceControlStatusKeys(state.activeContextRegistrations, branches).join("\n"));
  const shownPrKeys = React.useMemo(() => (shownPrKeySignature ? shownPrKeySignature.split("\n") : []), [shownPrKeySignature]);
  const branchPulls = useBranchTrackedPulls(shownPrKeys);
  const shownTrackedItems = React.useMemo((): TrackedItem[] => [...branchPulls, ...items], [branchPulls, items]);
  useTrackedItems(shownTrackedItems);
}
