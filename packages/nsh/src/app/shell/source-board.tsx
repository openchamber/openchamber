import { cleanup, computed, effect, signal, untracked } from "nsh";
import type { InputRef } from "nsh";
import * as React from "react";

import { useRepositoryHostProvider } from "@/components/references/referenceSources";
import { choiceForFocus, resolveBoardTab, shouldRememberAll, useBoardRepository } from "@/components/sourceBoard/boardRepository";
import { useBoardRevalidation } from "@/components/sourceBoard/useBoardRevalidation";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type { RepositoryReferenceKind, TrackerMappingResult } from "@/lib/api/types";
import { normalizeProjectPath, resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { useSourceControlProvider, useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { trackerPresentation } from "@/lib/trackers/presentation";
import { useTrackerDescriptor, useTrackerRegistry } from "@/lib/trackers/registry";
import { useTrackerSources, useTrackerSourcesPending } from "@/lib/trackers/sources";
import { trackerOfSource, trackerReferenceSource, repositoryKindOfTab } from "@/components/references/referencePickerItems";
import { currentTrackerAccountId, isTrackerConnected, refreshTrackers, useTrackerAuthEntry, useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useIsGitRepo } from "@/stores/useGitStore";
import { useSourceBoardChoice, useSourceBoardStore } from "@/stores/useSourceBoardStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useHook } from "../../state/hooks/use-hook";
import { useFireworksCelebration } from "../../ui/fireworks-context";
import type { IconName } from "../../ui/icons";
import { SourceBoardView } from "../../ui/source-board-view";
import type { SourceBoardProps } from "../../ui/source-board-view";
import { useSourceBoardBody } from "./source-board-body";
import type { SourceBoardActiveInput } from "./source-board-body";
import { NewWorktreeDialogHost } from "../worktrees/new-worktree-host";

const openIntegrationsSettings = () => {
  const ui = useUIStore.getState();
  ui.setSettingsPage("integrations");
  ui.setSettingsDialogOpen(true);
};

function useTrackerMapping(provider: string | null, enabled: boolean): TrackerMappingResult | null {
  const { trackers } = useRuntimeAPIs();
  const mapsProjects = useTrackerDescriptor(provider).capabilities.projectMapping;
  const accountId = currentTrackerAccountId(useTrackerAuthEntry(provider));
  const scope = provider ? `${provider}:${accountId}` : "";
  const [loaded, setLoaded] = React.useState<{ scope: string; mapping: TrackerMappingResult } | null>(null);
  React.useEffect(() => {
    if (!enabled || !provider || !mapsProjects || !trackers) return;
    let cancelled = false;
    void trackers.mappingGet(provider)
      .then((mapping) => { if (!cancelled) setLoaded({ scope, mapping }); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [enabled, mapsProjects, provider, scope, trackers]);
  return loaded && loaded.scope === scope ? loaded.mapping : null;
}

function useSourceBoardScope(sessionDirectory: string | null, loadProviders: boolean) {
  const { sourceControl, trackers } = useRuntimeAPIs();
  React.useEffect(() => {
    if (!loadProviders) return;
    const registry = useSourceControlProviderRegistry.getState();
    if (registry.status === "idle" || registry.status === "stale") void registry.refresh(sourceControl);
    const auth = useSourceControlAuthStore.getState();
    if (!auth.identitiesLoaded) void auth.refreshAll(sourceControl);
    if (trackers && useTrackerRegistry.getState().status === "idle") void refreshTrackers(trackers);
  }, [loadProviders, sourceControl, trackers]);
  const trackerTabs = useTrackerSources();
  const trackersPending = useTrackerSourcesPending();
  const projects = useProjectsStore((state) => state.projects);
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const choice = useSourceBoardChoice();
  const focusPending = useSourceBoardStore((state) => state.repositoryFocus !== null);
  const worktrees = useSessionUIStore((state) => sessionDirectory ? state.availableWorktreesByProject : null);
  const sessionProject = worktrees ? resolveProjectForSessionDirectory(projects, worktrees, sessionDirectory) : null;
  const project = projects.find((entry) => entry.id === choice.projectId)
    ?? sessionProject
    ?? projects.find((entry) => entry.id === activeProjectId)
    ?? projects[0]
    ?? null;
  const projectRoot = project ? normalizeProjectPath(project.path) : null;
  const storedAll = project ? choice.allRepositoriesByProject[project.id] : undefined;
  const storedPath = project ? choice.repositoryByProject[project.id] ?? null : null;
  const sessionRoot = project && project.id === sessionProject?.id && !storedAll && !storedPath
    ? normalizeProjectPath(sessionDirectory)
    : null;
  const sessionIsGitRepo = useIsGitRepo(sessionRoot);
  const discoveryRoot = sessionRoot && sessionIsGitRepo !== false
    ? sessionRoot
    : projectRoot;
  const repository = useBoardRepository(discoveryRoot, choiceForFocus({
    path: storedPath,
    all: storedAll,
  }, focusPending), { underRepository: discoveryRoot === projectRoot });
  const rememberAll = shouldRememberAll(repository, storedAll, focusPending);
  const directory = repository.directory;
  const allRepositories = repository.all ? repository.repositories : null;
  const hostProvider = useRepositoryHostProvider(allRepositories ? null : directory);
  const hasRepository = allRepositories !== null || (hostProvider !== "none" && hostProvider !== null);
  const connectedTrackers = React.useMemo(() => trackerTabs.map((descriptor) => descriptor.id), [trackerTabs]);
  const tab = resolveBoardTab({
    chosen: choice.tab,
    hasRepository,
    repositoryStatus: repository.status,
    trackers: { connected: connectedTrackers, pending: trackersPending },
  });
  const tracker = tab ? trackerOfSource(tab) : null;
  const trackerAuth = useTrackerAuthEntry(tracker);
  const trackerConnected = isTrackerConnected(trackerAuth);
  const trackerStatus = trackerAuth.status;
  const trackerCapabilities = useTrackerDescriptor(tracker).capabilities;
  const activateTrackerAccount = trackers ? async (provider: string, id: string) => {
    useTrackerAuthStore.getState().setStatus(provider, await trackers.authActivate(provider, id));
  } : undefined;
  const mapping = useTrackerMapping(tracker, trackerConnected);
  const containers = mapping?.connected ? mapping.containers : [];
  const storedContainerId = tracker ? choice.trackerContainerByProvider[tracker] ?? null : null;
  const containerId = storedContainerId && containers.some((container) => container.id === storedContainerId) ? storedContainerId : null;
  const repositoryProvider = hasRepository ? (allRepositories || hostProvider === "none" ? null : hostProvider) : null;
  const kindDescriptor = useSourceControlProvider(repositoryProvider);
  return {
    trackerTabs, trackersPending, projects, project, projectRoot, discoveryRoot, repository, rememberAll, directory, allRepositories,
    hasRepository, tab, tracker, mapping, containers, containerId, repositoryProvider,
    repositoryTerm: kindDescriptor.terminology.changeRequest, repositoryDiscussions: kindDescriptor.features.discussions,
    trackerCapabilities, connectedTrackerAccounts: trackerStatus?.connected ? trackerStatus.accounts : undefined, activateTrackerAccount,
  };
}

export type SourceBoardScope = ReturnType<typeof useSourceBoardScope>;

type ReadActive = () => NonNullable<SourceBoardProps["active"]>;

function SourceBoardActiveBinding(props: {
  input: SourceBoardActiveInput;
  setActive: (read: ReadActive | null, previous?: ReadActive) => void;
}) {
  const active = useHook(() => useSourceBoardBody(props.input));
  props.setActive(active);
  cleanup(() => props.setActive(null, active));
  return null;
}

export function SourceBoardHost(props: { open: boolean; mobile?: { sessionDirectory: string | null; onLeave: () => void; onClose: () => void; openChanges: () => void } }) {
  const scope = useHook(() => {
    useBoardRevalidation(props.open);
    return useSourceBoardScope(props.mobile?.sessionDirectory ?? null, Boolean(props.mobile && props.open));
  });
  const listWidth = useHook(() => useSourceBoardStore((state) => state.listWidth));
  const repositoryKind = signal<RepositoryReferenceKind | undefined>(undefined);
  const active = signal<ReadActive | null>(null);
  const { triggerFireworks } = useFireworksCelebration();
  let search: InputRef | undefined;
  const focusSearch = () => { if (props.open) search?.focus(); };
  const celebrate = (volleys: number) => triggerFireworks({ kind: "merge", volleys });
  const openMobileChanges = () => {
    props.mobile?.onLeave();
    props.mobile?.openChanges();
  };
  const inputs = computed<SourceBoardActiveInput[]>(() => {
    const current = scope();
    const { tab, directory, allRepositories, containerId } = current;
    if (!tab) return [];
    const scopeKey = `${tab}:${tab === "repository" ? `${allRepositories ? "all:" : ""}${directory}` : containerId ?? ""}`;
    return [{ scope: current, tab, scopeKey, repositoryKind: repositoryKind(), isMobile: Boolean(props.mobile), openMobileChanges: props.mobile && openMobileChanges, onScreen: props.open, focusSearch, celebrate }];
  });
  const activeBoard = computed(() => {
    const read = active();
    const input = inputs()[0];
    if (!read || !input) return null;
    const board = read();
    return board.scopeKey === input.scopeKey ? board : null;
  });
  const setActive = (read: ReadActive | null, previous?: ReadActive) => {
    if (!previous || untracked(active) === previous) active.set(read);
  };
  const update = (patch: Parameters<ReturnType<typeof useSourceBoardStore.getState>["update"]>[0]) => useSourceBoardStore.getState().update(patch);
  effect(() => {
    const current = scope();
    if (current.rememberAll && current.project) {
      const projectId = current.project.id;
      untracked(() => update({ allRepositoriesByProject: { [projectId]: true } }));
    }
  });
  return (
    <>
      <Each of={inputs()} key={(input) => input.scopeKey}>{(input) => (
        <SourceBoardActiveBinding input={input()} setActive={setActive} />
      )}</Each>
      <SourceBoardView
        open={props.open}
        mobile={Boolean(props.mobile)}
        onLeave={props.mobile?.onLeave}
        onClose={props.mobile?.onClose}
        onOpenSettings={openIntegrationsSettings}
        listWidth={listWidth()}
        onListWidthChange={(width) => useSourceBoardStore.getState().setListWidth(width)}
        onSearchRef={(ref) => { search = ref; }}
        onWorktreeCreated={(path) => useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: path, preserveDirectoryOverride: true })}
        renderWorktreeDialog={(dialogProps) => <NewWorktreeDialogHost {...dialogProps} />}
        projects={scope().projects}
        project={scope().project}
        onSelectProject={(projectId) => {
          useSourceBoardStore.getState().clearRepositoryFocus();
          update({ projectId, tab: "repository" });
        }}
        repository={{
          status: scope().repository.status,
          root: scope().discoveryRoot,
          directory: scope().directory,
          repositories: scope().repository.repositories,
          all: scope().allRepositories !== null,
          allAvailable: scope().repository.allAvailable,
          choosable: scope().repository.choosable,
          discoveryFailed: scope().repository.discoveryFailed,
          retry: scope().repository.retry,
        }}
        repositoryTabs={scope().hasRepository ? {
          term: scope().repositoryProvider ? scope().repositoryTerm : activeBoard()?.browser.term ?? scope().repositoryTerm,
          discussions: scope().repositoryProvider ? scope().repositoryDiscussions : activeBoard()?.browser.discussions ?? scope().repositoryDiscussions,
        } : undefined}
        onSelectRepository={(repositoryPath) => {
          const project = scope().project;
          if (!project) return;
          useSourceBoardStore.getState().clearRepositoryFocus();
          update(repositoryPath === null
            ? { allRepositoriesByProject: { [project.id]: true }, tab: "repository" }
            : { repositoryByProject: { [project.id]: repositoryPath }, allRepositoriesByProject: { [project.id]: false }, tab: "repository" });
        }}
        trackerTabs={scope().trackerTabs.map((descriptor) => ({ ...descriptor, icon: trackerPresentation(descriptor.id).icon as IconName }))}
        trackersPending={scope().trackersPending}
        container={scope().tracker ? {
          entries: scope().containers,
          selected: scope().containerId,
          projectMapping: scope().trackerCapabilities.projectMapping,
          multipleAccounts: scope().trackerCapabilities.multipleAccounts,
          connectedAccounts: scope().connectedTrackerAccounts,
          activateAccount: scope().activateTrackerAccount,
          onSelect: (id) => {
            const tracker = scope().tracker;
            if (tracker) update({ trackerContainerByProvider: { [tracker]: id } });
          },
        } : undefined}
        onSelectKind={(kind) => {
          if (kind.startsWith("tracker:")) {
            update({ tab: trackerReferenceSource(kind.slice("tracker:".length)) });
            return;
          }
          repositoryKind.set(repositoryKindOfTab(kind));
          update({ tab: "repository" });
        }}
        active={activeBoard()}
      />
    </>
  );
}
