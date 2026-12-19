import * as React from "react";

import {
  commitDiscoveredRawWorktreesByProject,
  ensureRawWorktreesByProjectScope,
  refreshProjectWorktreeTopology,
  type RawWorktreesByProjectScope,
  type WorktreeTopologyRefreshDependencies,
} from "@/components/session/sidebar/sessionWorktreeMenu";
import { createWorktreeDiscoveryForce, readProjectWorktrees } from "@/components/session/sidebar/worktreeDiscoveryForce";
import { recordWorktreesSeen } from "@/components/session/sidebar/projects/worktreeFirstSeen";
import { useWorktreeTopologyEvents } from "@/hooks/useWorktreeTopologyEvents";
import { runBackgroundNetworkTask } from "@/lib/background-network";
import { checkIsGitRepository } from "@/lib/gitApi";
import { normalizePath } from "@/lib/pathNormalization";
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch";
import { resolveProjectRef } from "@/lib/worktreeSessionCreator";
import { listProjectWorktrees, partitionWorktreesByRegisteredProject, worktreeMapsEqual, type ProjectRef } from "@/lib/worktrees/worktreeManager";
import { getProjectWorktreeDiscovery } from "@/lib/worktrees/worktreeTopologyRefresh";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

const emptyScope = (): RawWorktreesByProjectScope => ({ runtimeKey: null, revision: 0, worktreesByProject: new Map() });

export const rawWorktreesByProjectRef = { current: emptyScope() };

const publishedWorktrees = () => useSessionUIStore.getState().availableWorktreesByProject;
const pathOf = (project: { path: string }) => normalizePath(project.path) ?? project.path;

const topologyDependencies = (projects: ReadonlyArray<ProjectRef>): WorktreeTopologyRefreshDependencies => ({
  projects,
  getCurrentProjects: () => useProjectsStore.getState().projects,
  rawWorktreesByProjectRef,
  getPublishedWorktreesByProject: publishedWorktrees,
  resolveProject: resolveProjectRef,
  listProjectWorktrees,
  partitionWorktreesByRegisteredProject,
  worktreeMapsEqual,
  recordWorktreesSeen,
  publishTopology: (next) => useSessionUIStore.setState(next),
  getRuntimeKey,
  now: Date.now,
});

export async function refreshWorktreeTopology(project: ProjectRef, canPublish: () => boolean): Promise<void> {
  const dependencies = topologyDependencies(useProjectsStore.getState().projects);
  await refreshProjectWorktreeTopology(project, null, {
    ...dependencies,
    listProjectWorktrees: async (target, options) => {
      const worktrees = await listProjectWorktrees(target, options);
      if (!canPublish()) throw new Error("The draft changed during worktree refresh");
      return worktrees;
    },
  });
}

export function useWorktreeTopology(): void {
  const projects = useProjectsStore((state) => state.projects);
  const isConnected = useConfigStore((state) => state.isConnected);
  const runtimeKey = getRuntimeKey();
  const discoveryKey = getProjectWorktreeDiscovery(projects, runtimeKey);
  const force = React.useRef(createWorktreeDiscoveryForce());
  const [revision, bumpRevision] = React.useReducer((current: number) => current + 1, 0);
  const requestDiscovery = React.useCallback((forced = false) => {
    force.current.request(forced);
    bumpRevision();
  }, []);
  const [unresolved, setUnresolved] = React.useState<ReadonlySet<string>>(new Set());
  const unresolvedRef = React.useRef(unresolved);
  unresolvedRef.current = unresolved;

  React.useEffect(() => {
    let cancelled = false;
    const discovery = force.current;
    const discover = async () => {
      const isCurrent = captureRuntimeInstance();
      const run = discovery.begin();
      const connectedAtStart = useConfigStore.getState().isConnected;
      const entries = useProjectsStore.getState().projects;
      if (!run.forceAll) {
        useSessionUIStore.setState({ worktreeDiscoveryByProject: new Map(entries.map((project) => [pathOf(project), "loading"])) });
      }
      if (entries.length === 0) {
        discovery.settle([]);
        rawWorktreesByProjectRef.current = emptyScope();
        setUnresolved(new Set());
        return;
      }
      const scope = ensureRawWorktreesByProjectScope({
        rawWorktreesByProjectRef, publishedWorktreesByProject: publishedWorktrees(), runtimeKey,
      });
      const capturedRevision = scope.revision;
      const worktreesByProject = new Map(scope.worktreesByProject);
      const isStale = () => cancelled || !isCurrent() || getRuntimeKey() !== runtimeKey;
      const failed = await readProjectWorktrees({
        projects: entries,
        run,
        worktreesByProject,
        normalizePath,
        isStale,
        isGitRepository: async (path) => useGitStore.getState().directories.get(path)?.isGitRepo ?? checkIsGitRepository(path),
        listWorktrees: listProjectWorktrees,
        runTask: runBackgroundNetworkTask,
      });
      if (isStale()) return;
      const registered = new Set(entries.map((project) => normalizePath(project.path)));
      for (const path of worktreesByProject.keys()) if (!registered.has(path)) worktreesByProject.delete(path);
      const committed = commitDiscoveredRawWorktreesByProject({
        rawWorktreesByProjectRef,
        runtimeKey,
        capturedRevision,
        nextRawWorktreesByProject: worktreesByProject,
        publishedWorktreesByProject: publishedWorktrees(),
        partitionWorktreesByRegisteredProject,
        projects: entries,
        worktreeMapsEqual,
        recordWorktreesSeen,
        publishTopology: (next) => useSessionUIStore.setState(next),
        requestRediscovery: requestDiscovery,
        now: Date.now,
      });
      if (!committed) {
        discovery.cancel();
        return;
      }
      discovery.settle(failed);
      setUnresolved(failed);
      useSessionUIStore.setState({
        worktreeDiscoveryByProject: new Map(entries.map((project) => [pathOf(project), failed.has(pathOf(project)) ? "error" : "ready"])),
      });
      if (failed.size > 0 && !connectedAtStart && useConfigStore.getState().isConnected) requestDiscovery(true);
    };
    void discover();
    return () => {
      cancelled = true;
      discovery.cancel();
    };
  }, [discoveryKey, requestDiscovery, runtimeKey, revision]);

  React.useEffect(() => {
    if (isConnected && unresolvedRef.current.size > 0) requestDiscovery(true);
  }, [isConnected, requestDiscovery]);

  const dependencies = React.useMemo(() => topologyDependencies(projects), [projects]);
  useWorktreeTopologyEvents({ enabled: true, runtimeKey, dependencies, requestDiscovery, setUnresolvedProjectPaths: setUnresolved });
}
