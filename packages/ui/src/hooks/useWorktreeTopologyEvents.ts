import React from 'react';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { normalizePath } from '@/components/session/sidebar/utils';
import {
  refreshProjectWorktreeTopology,
  type WorktreeTopologyRefreshDependencies,
} from '@/components/session/sidebar/sessionWorktreeMenu';
import {
  resolveProjectForCreatedSession,
  resolveProjectsForWorktreeChange,
} from '@/lib/worktrees/worktreeTopologyRefresh';
import type { ProjectRef } from '@/lib/worktrees/worktreeManager';
import { subscribeWorktreeTopologyRevalidation } from './worktreeTopologyRevalidation';

type WorktreeTopologyEventsArgs = {
  enabled: boolean;
  runtimeKey: string;
  dependencies: WorktreeTopologyRefreshDependencies;
  requestDiscovery: (force?: boolean) => void;
  setUnresolvedProjectPaths: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
};

export const useWorktreeTopologyEvents = ({
  enabled,
  runtimeKey,
  dependencies,
  requestDiscovery,
  setUnresolvedProjectPaths,
}: WorktreeTopologyEventsArgs): void => {
  React.useEffect(() => {
    if (!enabled) return;
    const refreshProjects = (projects: ProjectRef[]) => {
      for (const project of projects) {
        const projectPath = normalizePath(project.path);
        const refreshRuntime = getRuntimeKey();
        const publishDiscovery = (status: 'loading' | 'ready' | 'error') => {
          if (!projectPath || getRuntimeKey() !== refreshRuntime) return;
          useSessionUIStore.setState((state) => ({ worktreeDiscoveryByProject: new Map(state.worktreeDiscoveryByProject).set(projectPath, status) }));
        };
        publishDiscovery('loading');
        void refreshProjectWorktreeTopology(project, null, dependencies)
          .then(() => {
            if (!projectPath || getRuntimeKey() !== refreshRuntime) return;
            publishDiscovery('ready');
            setUnresolvedProjectPaths((current) => {
              if (!current.has(projectPath)) return current;
              const next = new Set(current);
              next.delete(projectPath);
              return next;
            });
          })
          .catch(() => {
            if (!projectPath || getRuntimeKey() !== refreshRuntime) return;
            publishDiscovery('error');
            setUnresolvedProjectPaths((current) => new Set(current).add(projectPath));
          });
      }
    };

    const unsubscribeEvents = subscribeOpenchamberEvents((event) => {
      if (event.type === 'session-created') {
        const project = resolveProjectForCreatedSession(event.directory, useProjectsStore.getState().projects);
        if (!project) {
          requestDiscovery();
          return;
        }
        refreshProjects([project]);
        return;
      }
      if (event.type !== 'worktree-changed') return;

      refreshProjects(resolveProjectsForWorktreeChange(event.directories));
    });
    return unsubscribeEvents;
  }, [dependencies, enabled, requestDiscovery, setUnresolvedProjectPaths]);

  React.useEffect(() => {
    if (!enabled) return;
    return subscribeWorktreeTopologyRevalidation(requestDiscovery, runtimeKey, {
      subscribeEvents: subscribeOpenchamberEvents,
      getRuntimeKey,
      now: () => Date.now(),
    });
  }, [enabled, requestDiscovery, runtimeKey]);
};
