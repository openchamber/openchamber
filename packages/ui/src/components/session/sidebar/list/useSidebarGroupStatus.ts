import React from 'react';
import type { ChildStoreManager } from '@/sync/child-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { isOpenCodeTrustPaused, subscribeOpenCodeTrust } from '@/lib/opencodeTrust';
import { normalizePath } from '../utils';
import type { SessionGroup } from '../types';
import type { ProjectSection } from '../projects/sessionProjectRender';
import { getSessionFolderScopes } from '../sessions/sessionFolderIdentity';
import type { SessionSidebarGroupStatus } from '../sessionSidebarRowModel';

export const useSidebarGroupStatus = ({
  childStores,
  sections,
  chatGroup,
  canGrantAccess,
}: {
  childStores: ChildStoreManager;
  sections: readonly ProjectSection[];
  chatGroup: SessionGroup | null;
  canGrantAccess: boolean;
}) => {
  const globalStatus = useGlobalSessionsStore((state) => state.status);
  const hasLoadedGlobalSessions = useGlobalSessionsStore((state) => state.hasLoaded);
  const groups = React.useMemo(() => [
    ...sections.flatMap((section) => section.groups.map((group) => ({ key: `${section.project.id}:${group.id}`, group }))),
    ...(chatGroup ? [{ key: 'activity:chats', group: chatGroup }] : []),
  ].map(({ key, group }) => ({
    key,
    archived: group.isArchivedBucket === true,
    directories: getSessionFolderScopes(group).map((scope) => normalizePath(scope.directory))
      .filter((directory): directory is string => Boolean(directory)),
  })), [chatGroup, sections]);
  const directories = React.useMemo(() => [...new Set(groups.flatMap((group) => group.directories))], [groups]);
  const bootstrapSnapshot = React.useSyncExternalStore(
    React.useCallback((notify) => directories.length > 0 ? childStores.subscribeBootstrap(notify) : () => undefined, [childStores, directories.length]),
    React.useCallback(() => directories.map((directory) => (
      `${directory}\u0000${childStores.getBootstrapState(directory) ?? ''}\u0000${childStores.getBootstrapFailure(directory) ?? ''}\u0000${childStores.getInitializationState(directory) ?? ''}\u0000${childStores.getInitializationFailure(directory) ?? ''}`
    )).join('\u0001'), [childStores, directories]),
    React.useCallback(() => '', []),
  );
  const pausedSnapshot = React.useSyncExternalStore(
    subscribeOpenCodeTrust,
    React.useCallback(() => directories.filter((directory) => isOpenCodeTrustPaused(directory)).join('\u0001'), [directories]),
    React.useCallback(() => '', []),
  );
  const groupStatusByKey = React.useMemo(() => {
    void bootstrapSnapshot;
    const pausedDirectories = new Set(pausedSnapshot ? pausedSnapshot.split('\u0001') : []);
    const statuses = new Map<string, SessionSidebarGroupStatus>();
    const failureOf = (directory: string): SessionSidebarGroupStatus | null => {
      const listFailed = childStores.getBootstrapState(directory) === 'failed';
      if (!listFailed && childStores.getInitializationState(directory) !== 'failed') return null;
      const failure = listFailed ? childStores.getBootstrapFailure(directory) : childStores.getInitializationFailure(directory);
      return {
        state: failure === 'os-permission' ? 'permission-denied' : listFailed ? 'load-failed' : 'initialization-failed',
        directory,
        canGrantAccess: failure === 'os-permission' && canGrantAccess,
      };
    };
    for (const { key, archived, directories: groupDirectories } of groups) {
      const problems = [
        ...groupDirectories.filter((directory) => pausedDirectories.has(directory))
          .map((directory): SessionSidebarGroupStatus => ({ state: 'trust-paused', directory, canGrantAccess: false })),
        ...groupDirectories.filter((directory) => !pausedDirectories.has(directory)).flatMap((directory) => failureOf(directory) ?? []),
      ];
      const [first, ...others] = problems;
      if (first) {
        statuses.set(key, others.length > 0 ? { ...first, others } : first);
      } else {
        const complete = hasLoadedGlobalSessions || (!archived && groupDirectories.length > 0
          && groupDirectories.every((directory) => childStores.getBootstrapState(directory) === 'complete'));
        statuses.set(key, {
          state: complete ? 'ready' : globalStatus === 'error' ? 'load-failed' : 'loading',
          directory: complete ? groupDirectories[0] ?? null : null,
          canGrantAccess: false,
        });
      }
    }
    return statuses;
  }, [bootstrapSnapshot, canGrantAccess, childStores, groups, globalStatus, hasLoadedGlobalSessions, pausedSnapshot]);
  return { groupStatusByKey, bootstrapSnapshot };
};
