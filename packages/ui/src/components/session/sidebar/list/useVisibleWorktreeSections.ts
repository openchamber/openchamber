import React from 'react';
import { useChildStoreManager } from '@/sync/sync-context';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionDraftsStore } from '@/stores/useSessionDraftsStore';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { nodeMarkOf, useNodesStore } from '@/lib/locations/nodes-store';
import { getWorktreeBootstrapState, subscribeWorktreeBootstrapState } from '@/lib/worktrees/worktreeBootstrap';
import { useRemovingWorktreePaths } from '@/lib/worktrees/worktreeRemovalState';
import type { ProjectSection } from '../projects/sessionProjectRender';
import { getSessionFolderScopes } from '../sessions/sessionFolderIdentity';
import type { SessionGroup } from '../types';
import { isPathWithinProject, normalizePath } from '../utils';
import { isGroupWork } from '../works/sidebarWorks';
import { useSidebarGroupStatus } from './useSidebarGroupStatus';

const NO_SECTIONS: readonly ProjectSection[] = [];
const SEPARATOR = '\u0001';

const looksEmpty = (group: SessionGroup, sessionsByScope: ReadonlyMap<string, ReadonlySet<string>>): boolean => {
  if (!isGroupWork(group) || group.space || !group.worktree || group.sessions.length > 0) return false;
  if (group.worktree.pinnedAt !== undefined || group.worktree.pinList !== undefined) return false;
  const directory = normalizePath(group.directory);
  return directory !== null && !sessionsByScope.get(directory)?.size;
};

const useUnsettledWorktrees = (directories: readonly string[]): ReadonlySet<string> => {
  const snapshot = React.useSyncExternalStore(
    subscribeWorktreeBootstrapState,
    React.useCallback(() => directories.filter((directory) => {
      const state = getWorktreeBootstrapState(directory);
      return state !== null && state.status !== 'ready';
    }).join(SEPARATOR), [directories]),
    React.useCallback(() => '', []),
  );
  return React.useMemo(() => new Set(snapshot ? snapshot.split(SEPARATOR) : []), [snapshot]);
};

export const useVisibleWorktreeSections = <T extends ProjectSection>(
  sections: T[],
  sessionsByScope: ReadonlyMap<string, ReadonlySet<string>>,
): T[] => {
  const showEmpty = useSessionDisplayStore((state) => state.showEmptyWorktrees);
  const childStores = useChildStoreManager();
  const candidates = React.useMemo(() => showEmpty ? NO_SECTIONS : sections.flatMap((section) => {
    const groups = section.groups.filter((group) => looksEmpty(group, sessionsByScope));
    return groups.length > 0 ? [{ ...section, groups }] : [];
  }), [sections, sessionsByScope, showEmpty]);
  const directories = React.useMemo(() => [...new Set(candidates.flatMap(({ groups }) => (
    groups.flatMap((group) => normalizePath(group.directory) ?? [])
  )))], [candidates]);

  const { groupStatusByKey } = useSidebarGroupStatus({ childStores, sections: candidates, chatGroup: null, canGrantAccess: false });
  const unsettled = useUnsettledWorktrees(directories);
  const removing = useRemovingWorktreePaths();
  const nodes = useNodesStore((state) => state.nodes);
  const remoteSessions = useSessionFoldersStore((state) => state.remoteSessions);
  const drafts = useSessionDraftsStore((state) => (state.runtimeKey === getRuntimeKey() ? state.drafts : null));
  const openDirectory = useSessionUIStore((state) => (
    state.currentSessionId ? state.currentSessionDirectory
      : state.newSessionDraft.open ? state.newSessionDraft.directoryOverride ?? null : null
  ));

  const hiddenKeys = React.useMemo(() => {
    const inUse = [openDirectory, ...(drafts ?? []).map((draft) => draft.directory)];
    const isHidden = (key: string, group: SessionGroup): boolean => {
      const directory = normalizePath(group.directory);
      if (!directory || groupStatusByKey.get(key)?.state !== 'ready') return false;
      if (nodeIdOfLocation(directory)) {
        const mark = nodeMarkOf(nodes, directory);
        if (mark?.state !== 'complete' || mark.clipped) return false;
      }
      return group.worktree?.worktreeStatus !== 'pending'
        && !unsettled.has(directory)
        && !removing.has(directory)
        && !inUse.some((path) => isPathWithinProject(path, directory))
        && !getSessionFolderScopes(group).some(({ scopeKey }) => remoteSessions.get(scopeKey)?.size);
    };
    return candidates.flatMap(({ project, groups }) => groups.flatMap((group) => {
      const key = `${project.id}:${group.id}`;
      return isHidden(key, group) ? [key] : [];
    })).join(SEPARATOR);
  }, [candidates, drafts, groupStatusByKey, nodes, openDirectory, remoteSessions, removing, unsettled]);

  const cacheRef = React.useRef(new WeakMap<T, { hidden: string; section: T }>());
  return React.useMemo(() => {
    if (!hiddenKeys) return sections;
    const hidden = new Set(hiddenKeys.split(SEPARATOR));
    return sections.map((section) => {
      const keys = section.groups.map((group) => `${section.project.id}:${group.id}`).filter((key) => hidden.has(key));
      if (keys.length === 0) return section;
      const signature = keys.join(SEPARATOR);
      const cached = cacheRef.current.get(section);
      if (cached?.hidden === signature) return cached.section;
      const visible = { ...section, groups: section.groups.filter((group) => !hidden.has(`${section.project.id}:${group.id}`)) };
      cacheRef.current.set(section, { hidden: signature, section: visible });
      return visible;
    });
  }, [hiddenKeys, sections]);
};
