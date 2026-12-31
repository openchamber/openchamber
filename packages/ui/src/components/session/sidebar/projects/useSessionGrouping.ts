import React from 'react';
import type { Session } from '@/lib/opencode/model';
import type { WorktreeMetadata } from '@/types/worktree';
import type { SessionGroup, SessionNode } from '../types';
import {
  dedupeSessionsById,
  normalizePath,
  namedBranch,
  resolveWorktreeGroupLabel,
} from '../utils';
import { getArchivedScopeKey } from '@/lib/sessionFolders/folderScopes';
import { getSessionLifecycleOrderValue } from '@/sync/session-ordering';
import { formatDirectoryName, formatPathForDisplay } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import { getWorktreeFirstSeenAt } from './worktreeFirstSeen';
import { buildProjectWorktreeIndex, findPrefixWorktreeEntry, isInsideWorktreeCheckout } from '../worktreeIndex';
import type { SpaceMark } from '@/lib/spaces/spaces-store';
import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import type { SidebarMachineWork } from '../types';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { resolveSessionNestingParentId } from '@/lib/sessionWorkLineage';
import { listedAsRoot } from '../list/sessionCollection';

type Args = {
  homeDirectory: string | null;
  worktreeMetadata: Map<string, WorktreeMetadata>;
  pinnedSessionIds: Set<string>;
  sessionOrderRanks: ReadonlyMap<string, number>;
  gitBranches: Map<string, string | null>;
  isVSCode: boolean;
  sessionById: ReadonlyMap<string, Session>;
  childrenMap: ReadonlyMap<string, readonly Session[]>;
  nestedSessionIds: ReadonlySet<string>;
  sessionOwners?: ReadonlyMap<string, { scopeDirectory: string; kind?: string; nodeId?: string; checkoutDirectory?: string }>;
  spacesByProject?: ReadonlyMap<string, readonly SpaceMark[]>;
  machineWorksByProject?: ReadonlyMap<string, readonly SidebarMachineWork[]>;
  machineNames?: ReadonlyMap<string, string>;
  machineWorktrees?: ReadonlyMap<string, WorktreeMetadata>;
  allWorktreeByPath?: ReadonlyMap<string, { meta: WorktreeMetadata }>;
  goneArchivedIds?: ReadonlySet<string>;
  runKeyBySessionId?: ReadonlyMap<string, string>;
};

const isArchivedSession = (session: Session): boolean => Boolean(session.time?.archived);

type SessionScopeOwners = Args['sessionOwners'];

const haveSameSessionScopes = (left: SessionScopeOwners, right: SessionScopeOwners): boolean => {
  if (left === right) return true;
  if (!left || !right || left.size !== right.size) return false;
  for (const [sessionId, owner] of right) {
    const previous = left.get(sessionId);
    if (previous?.scopeDirectory !== owner.scopeDirectory || previous.checkoutDirectory !== owner.checkoutDirectory) return false;
  }
  return true;
};

export const useSessionGrouping = (args: Args) => {
  const { t } = useI18n();
  const showSubagentSessions = useSessionDisplayStore((state) => state.showSubagentSessions);
  const gitBranchesRef = React.useRef(args.gitBranches);
  gitBranchesRef.current = args.gitBranches;
  const sessionOrderRanksRef = React.useRef(args.sessionOrderRanks);
  sessionOrderRanksRef.current = args.sessionOrderRanks;
  const sessionByIdRef = React.useRef(args.sessionById);
  sessionByIdRef.current = args.sessionById;
  const childrenMapRef = React.useRef(args.childrenMap);
  childrenMapRef.current = args.childrenMap;
  const nestedSessionIdsRef = React.useRef(args.nestedSessionIds);
  nestedSessionIdsRef.current = args.nestedSessionIds;
  const allWorktreeByPathRef = React.useRef(args.allWorktreeByPath);
  allWorktreeByPathRef.current = args.allWorktreeByPath;
  const sessionOwnersRef = React.useRef(args.sessionOwners);
  const sessionOwners = React.useMemo(() => {
    if (!haveSameSessionScopes(sessionOwnersRef.current, args.sessionOwners)) {
      sessionOwnersRef.current = args.sessionOwners;
    }
    return sessionOwnersRef.current;
  }, [args.sessionOwners]);
  const buildGroupedSessions = React.useCallback(
    (
      projectSessions: Session[],
      projectRoot: string | null,
      availableWorktrees: WorktreeMetadata[],
      projectRootBranch: string | null,
      projectIsRepo: boolean,
    ) => {
      const normalizedProjectRoot = normalizePath(projectRoot ?? null);
      const sortedProjectSessions = dedupeSessionsById(projectSessions);

      const sessionMap = sessionByIdRef.current;

      const worktreeByPath = buildProjectWorktreeIndex(availableWorktrees, normalizedProjectRoot);
      const projectSpaces = (normalizedProjectRoot && !args.isVSCode ? args.spacesByProject?.get(normalizedProjectRoot) : undefined) ?? [];
      const spaceByDirectory = new Map<string, SpaceMark>();
      for (const space of projectSpaces) {
        const directory = normalizePath(space.directory);
        if (directory) spaceByDirectory.set(directory, space);
      }

      const machineCheckouts = new Set<string>();
      for (const work of (normalizedProjectRoot && !args.isVSCode ? args.machineWorksByProject?.get(normalizedProjectRoot) : undefined) ?? []) {
        const directory = normalizePath(work.directory);
        if (directory) machineCheckouts.add(directory);
      }
      const machineByDirectory = new Map<string, SidebarMachineWork>();
      for (const [directory, worktree] of args.machineWorktrees ?? []) {
        if (!machineCheckouts.has(worktree.projectDirectory) && worktree.projectDirectory !== normalizedProjectRoot) continue;
        const nodeId = nodeIdOfLocation(directory);
        if (nodeId) machineByDirectory.set(directory, { directory, nodeId, name: args.machineNames?.get(nodeId) ?? '' });
      }

      const getSessionWorktree = (session: Session): WorktreeMetadata | null => {
        const sessionDirectory = normalizePath((session as Session & { directory?: string | null }).directory ?? null);
        const sessionWorktreeMeta = args.worktreeMetadata.get(session.id) ?? null;
        if (sessionWorktreeMeta) return sessionWorktreeMeta;
        if (sessionDirectory && sessionDirectory !== normalizedProjectRoot) {
          const ownerScope = sessionOwners?.get(session.id)?.scopeDirectory;
          const worktree = findPrefixWorktreeEntry(sessionDirectory, worktreeByPath);
          if (worktree && isInsideWorktreeCheckout(worktree, ownerScope)) {
            return worktree;
          }
          const crossProject = allWorktreeByPathRef.current
            ? findPrefixWorktreeEntry(sessionDirectory, allWorktreeByPathRef.current)?.meta ?? null
            : null;
          if (crossProject && isInsideWorktreeCheckout(crossProject, ownerScope)) {
            return crossProject;
          }
        }
        return null;
      };

      const claimedSessionIds = new Set<string>();
      const buildProjectNode = (session: Session): SessionNode => {
        claimedSessionIds.add(session.id);
        const children = isArchivedSession(session) ? [] : childrenMapRef.current.get(session.id) ?? [];
        const childNodes: SessionNode[] = [];
        for (const child of children) {
          if (isArchivedSession(child) || claimedSessionIds.has(child.id)) continue;
          childNodes.push(buildProjectNode(child));
        }
        return { session, children: childNodes, worktree: getSessionWorktree(session) };
      };

      const isHiddenSubsession = (session: Session): boolean => {
        const parentID = session.parentID;
        if (!parentID) return false;
        if (isArchivedSession(session)) return true;
        const parentSession = sessionMap.get(parentID);
        return Boolean(parentSession && isArchivedSession(parentSession));
      };

      const rootCandidates = sortedProjectSessions.filter((session) => (
        isArchivedSession(session)
          ? !session.parentID
          : listedAsRoot(session, nestedSessionIdsRef.current, showSubagentSessions)
      ));

      const isInNestingCycle = (session: Session): boolean => {
        const seen = new Set<string>();
        let current: Session | undefined = session;
        while (current && !isArchivedSession(current)) {
          if (seen.has(current.id)) return true;
          seen.add(current.id);
          const parentId = resolveSessionNestingParentId(current, (id) => sessionMap.get(id));
          current = parentId && sessionMap.has(parentId) ? sessionMap.get(parentId) : undefined;
        }
        return false;
      };

      const roots: SessionNode[] = [];
      const addRoot = (session: Session): void => {
        if (claimedSessionIds.has(session.id)) return;
        roots.push(buildProjectNode(session));
      };
      rootCandidates.forEach(addRoot);
      sortedProjectSessions.forEach((session) => {
        if (!claimedSessionIds.has(session.id) && !isHiddenSubsession(session) && isInNestingCycle(session)) addRoot(session);
      });

      const groupedNodes = new Map<string, SessionNode[]>();
      const archivedKey = '__archived__';

      const getGroupKey = (session: Session) => {
        if (session.time?.archived || args.goneArchivedIds?.has(session.id)) return archivedKey;
        if (args.isVSCode) return normalizedProjectRoot ?? '__project_root__';
        const resolvedOwner = sessionOwners?.get(session.id);
        const resolvedScope = resolvedOwner?.scopeDirectory;
        if (resolvedOwner?.kind !== 'node' && args.runKeyBySessionId?.has(session.id)) return normalizedProjectRoot ?? '__project_root__';
        if (resolvedScope) {
          if (resolvedScope === normalizedProjectRoot) return normalizedProjectRoot ?? '__project_root__';
          if (resolvedOwner?.kind === 'node' && resolvedOwner.nodeId) {
            return machineByDirectory.has(resolvedScope) ? resolvedScope : normalizedProjectRoot ?? '__project_root__';
          }
          if (spaceByDirectory.has(resolvedScope)) return resolvedScope;
          const scopeWorktree = findPrefixWorktreeEntry(resolvedScope, worktreeByPath);
          if (scopeWorktree) return normalizePath(scopeWorktree.path) ?? scopeWorktree.path;
        }
        const metadataPath = normalizePath(args.worktreeMetadata.get(session.id)?.path ?? null);
        const normalizedDir = metadataPath ?? resolveGlobalSessionDirectory(session);
        if (!normalizedDir) return normalizedProjectRoot ?? '__project_root__';
        if (normalizedDir === normalizedProjectRoot) return normalizedProjectRoot ?? '__project_root__';
        const dirWorktree = findPrefixWorktreeEntry(normalizedDir, worktreeByPath);
        if (dirWorktree) return normalizePath(dirWorktree.path) ?? dirWorktree.path;
        return normalizedProjectRoot ?? '__project_root__';
      };

      roots.forEach((node) => {
        const groupKey = getGroupKey(node.session);
        if (!groupedNodes.has(groupKey)) groupedNodes.set(groupKey, []);
        groupedNodes.get(groupKey)?.push(node);
      });

      const rootKey = normalizedProjectRoot ?? '__project_root__';
      const groups: SessionGroup[] = [{
        id: 'root',
        label: (projectIsRepo && projectRootBranch && projectRootBranch !== 'HEAD')
          ? t('sessions.sidebar.grouping.projectRootWithBranch', { branch: projectRootBranch })
          : t('sessions.sidebar.grouping.projectRoot'),
        branch: projectRootBranch ?? null,
        description: normalizedProjectRoot ? formatPathForDisplay(normalizedProjectRoot, args.homeDirectory) : null,
        isMain: true,
        isArchivedBucket: false,
        worktree: null,
        directory: normalizedProjectRoot,
        folderScopeKey: normalizedProjectRoot,
        ...(machineCheckouts.size > 0 && normalizedProjectRoot ? {
          folderScopes: [normalizedProjectRoot, ...machineCheckouts].map((directory) => ({ scopeKey: directory, directory })),
        } : {}),
        sessions: groupedNodes.get(rootKey) ?? [],
      }];

      const worktreeActivityInfo = new Map<string, { hasActiveSession: boolean; lastUpdatedAt: number }>();
      availableWorktrees.forEach((meta) => {
        const directory = normalizePath(meta.path) ?? meta.path;
        const sessionsInWorktree = groupedNodes.get(directory) ?? [];
        const hasActiveSession = sessionsInWorktree.length > 0;
        const lastUpdatedAt = sessionsInWorktree.reduce((max, node) => {
          const updatedAt = getSessionLifecycleOrderValue(node.session, sessionOrderRanksRef.current);
          if (!Number.isFinite(updatedAt)) {
            return max;
          }
          return Math.max(max, updatedAt);
        }, 0);

        worktreeActivityInfo.set(directory, { hasActiveSession, lastUpdatedAt });
      });

      const compareWorktreeLabels = (a: WorktreeMetadata, b: WorktreeMetadata): number => {
        const aLabel = (a.label || a.branch || a.name || a.path || '').toLowerCase();
        const bLabel = (b.label || b.branch || b.name || b.path || '').toLowerCase();
        return aLabel.localeCompare(bLabel);
      };
      const sortedWorktrees = [...availableWorktrees].sort((a, b) => {
        const aDir = normalizePath(a.path) ?? a.path;
        const bDir = normalizePath(b.path) ?? b.path;
        const aInfo = worktreeActivityInfo.get(aDir) ?? { hasActiveSession: false, lastUpdatedAt: 0 };
        const bInfo = worktreeActivityInfo.get(bDir) ?? { hasActiveSession: false, lastUpdatedAt: 0 };

        if (aInfo.hasActiveSession !== bInfo.hasActiveSession) {
          return aInfo.hasActiveSession ? -1 : 1;
        }

        if (aInfo.hasActiveSession && bInfo.hasActiveSession) {
          return bInfo.lastUpdatedAt - aInfo.lastUpdatedAt;
        }

        const aSeen = getWorktreeFirstSeenAt(a.path);
        const bSeen = getWorktreeFirstSeenAt(b.path);
        if (aSeen !== bSeen) {
          return bSeen - aSeen;
        }

        return compareWorktreeLabels(a, b);
      });

      const worktreeGroups = args.isVSCode ? [] : sortedWorktrees;
      worktreeGroups.forEach((meta) => {
        const directory = normalizePath(meta.path) ?? meta.path;
        const currentBranch = namedBranch(gitBranchesRef.current.get(directory)?.trim());
        const metadataBranch = meta.branch?.trim() || null;
        const label = resolveWorktreeGroupLabel(meta, currentBranch, formatDirectoryName(directory, args.homeDirectory) || directory);

        groups.push({
          id: `worktree:${directory}`,
          label,
          branch: currentBranch || metadataBranch,
          description: formatPathForDisplay(directory, args.homeDirectory),
          isMain: false,
          isArchivedBucket: false,
          worktree: meta,
          directory,
          folderScopeKey: directory,
          sessions: groupedNodes.get(directory) ?? [],
        });
      });

      for (const [directory, space] of spaceByDirectory) {
        groups.push({
          id: `space:${space.id}`,
          label: space.name || t('sessions.sidebar.grouping.spaceUnnamed'),
          branch: null,
          description: null,
          isMain: false,
          isArchivedBucket: false,
          worktree: null,
          space,
          directory,
          folderScopeKey: directory,
          sessions: groupedNodes.get(directory) ?? [],
        });
      }

      for (const [directory, machine] of machineByDirectory) {
        const machineName = machine.name || t('sessions.sidebar.grouping.machineUnnamed');
        groups.push({
          id: `node:${directory}`,
          label: formatDirectoryName(machinePathOf(directory), null) || machineName,
          branch: null,
          description: null,
          isMain: false,
          isArchivedBucket: false,
          worktree: args.machineWorktrees?.get(directory) ?? null,
          machine: { ...machine, name: machineName },
          directory,
          folderScopeKey: directory,
          sessions: groupedNodes.get(directory) ?? [],
        });
      }

      const archivedSessions = groupedNodes.get(archivedKey) ?? [];
      if (archivedSessions.length > 0) {
        groups.push({
          id: 'archived',
          label: t('sessions.sidebar.grouping.archived'),
          branch: null,
          description: t('sessions.sidebar.grouping.archivedDescription'),
          isMain: false,
          isArchivedBucket: true,
          worktree: null,
          directory: null,
          folderScopeKey: !args.isVSCode && normalizedProjectRoot ? getArchivedScopeKey(normalizedProjectRoot) : null,
          sessions: archivedSessions,
        });
      }

      return groups;
    },
    [args.homeDirectory, args.worktreeMetadata, args.isVSCode, sessionOwners, args.spacesByProject, args.machineWorksByProject, args.machineWorktrees, args.goneArchivedIds, args.machineNames, args.runKeyBySessionId, showSubagentSessions, t],
  );

  const getGroupingSessions = React.useCallback((projectSessions: readonly Session[]): Session[] => {
    const sessionMap = sessionByIdRef.current;
    const included = new Set<string>();
    const traversedDescendants = new Set<string>();
    const result: Session[] = [];
    const add = (session: Session): void => {
      if (included.has(session.id)) return;
      included.add(session.id);
      result.push(session);
    };
    const visitDescendants = (session: Session): void => {
      if (traversedDescendants.has(session.id)) return;
      traversedDescendants.add(session.id);
      add(session);
      for (const child of childrenMapRef.current.get(session.id) ?? []) {
        if (included.has(child.id)) result.push(child);
        visitDescendants(child);
      }
    };
    for (const session of projectSessions) {
      visitDescendants(session);
      const ancestors = new Set<string>([session.id]);
      let current = session;
      while (true) {
        const parentId = resolveSessionNestingParentId(current, (id) => sessionMap.get(id));
        const parent = parentId ? sessionMap.get(parentId) : undefined;
        if (!parent || ancestors.has(parent.id)) break;
        ancestors.add(parent.id);
        add(parent);
        current = parent;
      }
    }
    return result;
  }, []);

  return {
    buildGroupedSessions,
    getGroupingSessions,
  };
};
