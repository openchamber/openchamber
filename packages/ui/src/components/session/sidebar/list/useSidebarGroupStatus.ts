import React from 'react';
import type { ChildStoreManager } from '@/sync/child-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { isOpenCodeTrustPaused, subscribeOpenCodeTrust } from '@/lib/opencodeTrust';
import { normalizePath } from '../utils';
import type { SessionGroup, SessionGroupFolderScope } from '../types';
import type { ProjectSection } from '../projects/sessionProjectRender';
import { getGroupFolderOwnerKey, getSessionFolderOwnerKey, getSessionFolderScopes } from '../sessions/sessionFolderIdentity';
import { sidebarSectionActivityKey, type SessionSidebarGroupStatus, type SessionSidebarOwnerAuthority } from '../sessionSidebarRowModel';

export const useSidebarGroupStatus = ({
  childStores,
  sections,
  hiddenFolderScopes,
  chatGroup,
  machineChatGroups,
  canGrantAccess,
}: {
  childStores: ChildStoreManager;
  sections: readonly ProjectSection[];
  hiddenFolderScopes?: ReadonlyMap<string, readonly SessionGroupFolderScope[]>;
  chatGroup: SessionGroup | null;
  machineChatGroups?: ReadonlyMap<string, SessionGroup>;
  canGrantAccess: boolean;
}) => {
  const globalStatus = useGlobalSessionsStore((state) => state.status);
  const hasLoadedGlobalSessions = useGlobalSessionsStore((state) => state.hasLoaded);
  const groups = React.useMemo(() => [
    ...sections.flatMap((section) => section.groups.map((group) => ({ key: `${section.project.id}:${group.id}`, group }))),
    ...(chatGroup ? [{ key: 'activity:chats', group: chatGroup }] : []),
    ...[...machineChatGroups ?? []].map(([nodeId, group]) => ({ key: `activity:${sidebarSectionActivityKey(`${nodeId}/chats`)}`, group })),
  ].map(({ key, group }) => ({
    key,
    archived: group.isArchivedBucket === true,
    directories: getSessionFolderScopes(group).map((scope) => normalizePath(scope.directory))
      .filter((directory): directory is string => Boolean(directory)),
  })), [chatGroup, machineChatGroups, sections]);
  const directories = React.useMemo(() => {
    const all = new Set(groups.flatMap((group) => group.directories));
    for (const scopes of hiddenFolderScopes?.values() ?? []) {
      for (const scope of scopes) if (scope.directory) all.add(scope.directory);
    }
    return [...all];
  }, [groups, hiddenFolderScopes]);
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
  const folderAuthorityByOwner = React.useMemo(() => {
    void bootstrapSnapshot;
    const complete = globalStatus === 'ready';
    const authorities = new Map<string, SessionSidebarOwnerAuthority>();
    for (const section of sections) {
      for (const group of section.groups) {
        const ownerKey = getGroupFolderOwnerKey(section.project.id, group);
        if (!ownerKey) continue;
        const visible = getSessionFolderScopes(group);
        const hidden = group.isMain && hiddenFolderScopes?.get(section.project.normalizedPath);
        const scopes = hidden ? [...visible, ...hidden] : visible;
        const current = authorities.get(ownerKey);
        const scopeKeys = new Set(current?.scopeKeys);
        const incompleteScopeKeys = new Set(current?.incompleteScopeKeys);
        for (const scope of scopes) {
          scopeKeys.add(scope.scopeKey);
          const directory = normalizePath(scope.directory);
          if (directory && childStores.getBootstrapState(directory) !== 'complete') incompleteScopeKeys.add(scope.scopeKey);
        }
        authorities.set(ownerKey, { scopeKeys: [...scopeKeys], complete, incompleteScopeKeys: [...incompleteScopeKeys] });
      }
    }
    for (const group of [...(chatGroup ? [chatGroup] : []), ...machineChatGroups?.values() ?? []]) {
      const ownerKey = getSessionFolderOwnerKey(null, group.directory);
      if (ownerKey) authorities.set(ownerKey, { scopeKeys: getSessionFolderScopes(group).map((scope) => scope.scopeKey), complete });
    }
    return authorities;
  }, [bootstrapSnapshot, chatGroup, childStores, globalStatus, hiddenFolderScopes, machineChatGroups, sections]);
  return { groupStatusByKey, folderAuthorityByOwner };
};
