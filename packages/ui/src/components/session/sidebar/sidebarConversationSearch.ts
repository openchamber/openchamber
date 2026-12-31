import React from 'react';
import type { Session } from '@/lib/opencode/model';
import type { ConversationMetadata } from '@/lib/search/conversationSearch';
import { getChildLinkVersion, getIndexedParentId, subscribeChildLinks } from '@/sync/session-children-window';
import type { WorktreeMetadata } from '@/types/worktree';
import type { DirectoryOwner, SidebarNodeWork } from './sessions/sessionOwnership';
import { normalizePath } from './utils';
import type { ReadOnlySessionAssociation } from '@/lib/worktrees/readOnlySessionAssociation';
import { isSidebarMachineDirectoryShown, NO_HIDDEN_MACHINE_IDS } from './list/sidebarMachineVisibility';

type SearchProject = { id: string; label?: string; normalizedPath: string };
type ScopeInput = {
  projects: readonly SearchProject[];
  worktrees: ReadonlyMap<string, WorktreeMetadata[]>;
  knownDirectories: ReadonlySet<string>;
  isVSCode: boolean;
  nestedSessionOwners?: ReadonlyMap<string, ReadOnlySessionAssociation>;
  machineCheckouts?: readonly SidebarNodeWork[];
  showOtherMachines?: boolean;
  hiddenMachineIds?: ReadonlySet<string>;
};

export function resolveSidebarSearchScope({ projects, worktrees, knownDirectories, isVSCode, nestedSessionOwners, machineCheckouts = [], showOtherMachines = true, hiddenMachineIds = NO_HIDDEN_MACHINE_IDS }: ScopeInput) {
  const knownDirectoryKeys = new Set([...knownDirectories].map((directory) => normalizePath(directory)));
  const roots = new Set<string>();
  for (const project of projects) {
    roots.add(project.normalizedPath);
    for (const worktree of worktrees.get(project.normalizedPath) ?? []) roots.add(normalizePath(worktree.path) ?? worktree.path);
  }
  for (const checkout of machineCheckouts) {
    if (hiddenMachineIds.has(checkout.nodeId)) continue;
    for (const directory of [checkout.directory, ...(checkout.worktrees ?? []), ...(checkout.chosenWorktrees ?? [])]) {
      const root = normalizePath(directory);
      if (root) roots.add(root);
    }
  }
  const isAdmitted = (directory: string | null): boolean => {
    const normalized = normalizePath(directory);
    if (!normalized) return false;
    if (knownDirectoryKeys.has(normalized)) return true;
    if (isVSCode) return false;
    let candidate: string | null = normalized;
    while (candidate) {
      if (roots.has(candidate) || knownDirectoryKeys.has(candidate)) return true;
      const slash = candidate.lastIndexOf('/');
      candidate = slash > 0 ? candidate.slice(0, slash) : null;
    }
    return false;
  };
  const isSessionAdmitted = (directory: string | null, sessionId?: string): boolean => {
    if (!isSidebarMachineDirectoryShown(directory, showOtherMachines, hiddenMachineIds)) return false;
    return isAdmitted(directory) || Boolean(!isVSCode && sessionId && nestedSessionOwners?.has(sessionId)
      && nestedSessionOwners.get(sessionId)?.directory === normalizePath(directory));
  };
  const directories = isVSCode ? [...knownDirectories].sort() : undefined;
  return { directories, available: directories === undefined || directories.length > 0, isAdmitted, isSessionAdmitted };
}

export function sidebarSearchMetadata(input: {
  sessions: readonly Session[];
  isAdmitted: (directory: string | null, sessionId?: string) => boolean;
  owners: ReadonlyMap<string, DirectoryOwner>;
  projects: readonly SearchProject[];
  worktrees: ReadonlyMap<string, WorktreeMetadata[]>;
  goneArchivedIds?: ReadonlySet<string>;
}): ConversationMetadata[] {
  const seen = new Set<string>();
  const projects = new Map(input.projects.map((project) => [project.id, project]));
  return input.sessions.flatMap((session) => {
    const directory = normalizePath(session.directory);
    const archived = Boolean(session.time?.archived) || Boolean(input.goneArchivedIds?.has(session.id));
    if (session.parentID || seen.has(session.id) || !input.isAdmitted(directory, !archived ? session.id : undefined)) return [];
    seen.add(session.id);
    const owner = input.owners.get(session.id);
    const project = owner ? projects.get(owner.projectId) : undefined;
    const worktree = owner ? input.worktrees.get(project?.normalizedPath ?? owner.projectRoot)?.find((worktree) => normalizePath(worktree.path) === owner.scopeDirectory) : undefined;
    return [{ sessionId: session.id, title: session.title ?? '', directory, archived, updatedAt: session.time?.updated, projectLabel: project?.label ?? project?.normalizedPath.split('/').pop() ?? null, worktreeLabel: worktree?.branch ?? worktree?.name ?? null }];
  });
}

function excludeChildSearchResults<T extends { sessionId: string }>(
  results: readonly T[],
  sessions: readonly Session[],
): T[] {
  const childIds = new Set(sessions.flatMap((session) => (session.parentID ? [session.id] : [])));
  return results.filter((result) => !childIds.has(result.sessionId) && !getIndexedParentId(result.sessionId));
}

const NO_RESULTS: never[] = [];

export function useExcludeChildSearchResults<T extends { sessionId: string }>(
  results: readonly T[],
  sessions: readonly Session[],
): T[] {
  const active = results.length > 0;
  const linkVersion = React.useSyncExternalStore(
    React.useCallback((notify: () => void) => (active ? subscribeChildLinks(notify) : () => undefined), [active]),
    React.useCallback(() => (active ? getChildLinkVersion() : 0), [active]),
    () => 0,
  );
  return React.useMemo(
    () => (active ? excludeChildSearchResults(results, sessions) : NO_RESULTS),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- linkVersion invalidates getIndexedParentId lookups
    [active, linkVersion, results, sessions],
  );
}
