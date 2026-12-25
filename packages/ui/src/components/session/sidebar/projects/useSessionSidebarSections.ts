import React from 'react';
import type { Session } from '@/lib/opencode/model';
import type { SessionGroup } from '../types';
import { dedupeSessionsById, normalizePath } from '../utils';
import type { WorktreeMetadata } from '@/types/worktree';
import { streamPerfCount } from '@/stores/utils/streamDebug';
import { getSessionFolderScopes } from '../sessions/sessionFolderIdentity';
import { buildWorktreeByPathIndex, findPrefixWorktreeEntry } from '../worktreeIndex';

type ProjectItem = {
  id: string;
  path: string;
  label?: string;
  normalizedPath: string;
  icon?: string;
  color?: string;
  iconImage?: { mime: string; updatedAt: number; source: 'custom' | 'auto' };
  iconBackground?: string;
};

type ProjectSection = {
  project: ProjectItem;
  groups: SessionGroup[];
};

type ProjectSectionCacheEntry = {
  project: ProjectItem;
  activeSessions: Session[];
  archivedSessions: Session[];
  groupingSessions: Session[];
  availableWorktrees: WorktreeMetadata[];
  rootBranch: string | null;
  worktreeBranchesKey: string;
  foreignWorktreesKey: string;
  worktreeRanksKey: string;
  isRepo: boolean;
  buildGroupedSessions: Args['buildGroupedSessions'];
  sessionById: Args['sessionById'];
  childrenMap: Args['childrenMap'];
  allWorktreeByPath: ReturnType<typeof buildWorktreeByPathIndex<ProjectItem>>;
  section: ProjectSection;
};

const worktreeBranchesKeyFor = (
  worktrees: WorktreeMetadata[],
  gitBranches: ReadonlyMap<string, string | null>,
): string => worktrees
  .map((worktree) => {
    const directory = normalizePath(worktree.path) ?? worktree.path;
    return `${directory}=${gitBranches.get(directory) ?? ''}`;
  })
  .join('\n');

const foreignWorktreesKeyFor = (
  projectRoot: string,
  sessions: readonly Session[],
  allWorktreeByPath: ReadonlyMap<string, { meta: WorktreeMetadata; project: ProjectItem }>,
): string => {
  if (allWorktreeByPath.size === 0) return '';
  let entries: string[] | null = null;
  for (const session of sessions) {
    const directory = normalizePath(session.directory ?? null);
    if (!directory || directory === projectRoot) continue;
    const hit = findPrefixWorktreeEntry(directory, allWorktreeByPath);
    if (!hit || hit.project.normalizedPath === projectRoot) continue;
    const path = normalizePath(hit.meta.path) ?? hit.meta.path;
    entries ??= [];
    entries.push(`${session.id}=${path}:${hit.meta.branch ?? ''}`);
  }
  return entries ? entries.join('\n') : '';
};

const worktreeRanksKeyFor = (
  sessions: Session[],
  worktrees: WorktreeMetadata[],
  sessionOrderRanks: ReadonlyMap<string, number>,
): string => worktrees.length === 0
  ? ''
  : sessions.map((session) => sessionOrderRanks.get(session.id) ?? '').join(',');

const EMPTY_WORKTREES: WorktreeMetadata[] = [];

type Args = {
  normalizedProjects: ProjectItem[];
  getSessionsForProject: (projectId: string) => Session[];
  getArchivedSessionsForProject: (projectId: string) => Session[];
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>;
  projectRepoStatus: Map<string, boolean | null>;
  projectRootBranches: Map<string, string | null>;
  gitBranches: ReadonlyMap<string, string | null>;
  sessionOrderRanks: ReadonlyMap<string, number>;
  lastRepoStatus: boolean;
  buildGroupedSessions: (
    sessions: Session[],
    projectRoot: string,
    availableWorktrees: WorktreeMetadata[],
    rootBranch: string | null,
    isRepo: boolean,
  ) => SessionGroup[];
  getGroupingSessions: (sessions: readonly Session[]) => Session[];
  sessionById: ReadonlyMap<string, Session>;
  childrenMap: ReadonlyMap<string, readonly Session[]>;
};

export const useSessionSidebarSections = (args: Args) => {
  const {
    normalizedProjects,
    getSessionsForProject,
    getArchivedSessionsForProject,
    availableWorktreesByProject,
    projectRepoStatus,
    projectRootBranches,
    gitBranches,
    sessionOrderRanks,
    lastRepoStatus,
    buildGroupedSessions,
    getGroupingSessions,
    sessionById,
    childrenMap,
  } = args;
  const lineageSessionsRef = React.useRef(sessionById);
  const projectSectionCacheRef = React.useRef<Map<string, ProjectSectionCacheEntry>>(new Map());

  const allWorktreeByPath = React.useMemo(
    () => buildWorktreeByPathIndex(availableWorktreesByProject, normalizedProjects),
    [availableWorktreesByProject, normalizedProjects],
  );
  const projectSections = React.useMemo<ProjectSection[]>(() => {
    const previousCache = projectSectionCacheRef.current;
    const nextCache = new Map<string, ProjectSectionCacheEntry>();
    const lineageSessions = lineageSessionsRef.current;
    const sameIds = lineageSessions === sessionById
      || (lineageSessions.size === sessionById.size && [...sessionById.keys()].every((id) => lineageSessions.has(id)));
    lineageSessionsRef.current = sessionById;
    let reusedSections = 0;
    let rebuiltSections = 0;
    const sameSessions = (left: Session[], right: Session[]): boolean => (
      left === right || left.length === right.length && left.every((session, index) => session === right[index])
    );

    const sections = normalizedProjects.map((project) => {
      const activeSessions = getSessionsForProject(project.id);
      const archivedSessions = getArchivedSessionsForProject(project.id);
      const cached = previousCache.get(project.id);
      const sameLineage = cached !== undefined && cached.childrenMap === childrenMap
        && (cached.sessionById === sessionById || (sameIds && cached.sessionById === lineageSessions
          && cached.groupingSessions.every((session) => sessionById.get(session.id) === session)))
        && cached.allWorktreeByPath === allWorktreeByPath && cached.project === project
        && sameSessions(cached.activeSessions, activeSessions) && sameSessions(cached.archivedSessions, archivedSessions);
      const projectSessions = sameLineage ? null : dedupeSessionsById([...activeSessions, ...archivedSessions]);
      const groupingSessions = projectSessions ? getGroupingSessions(projectSessions) : cached?.groupingSessions ?? [];
      const worktreesForProject = availableWorktreesByProject.get(project.normalizedPath) ?? EMPTY_WORKTREES;
      const isRepo = projectRepoStatus.has(project.id)
        ? Boolean(projectRepoStatus.get(project.id))
        : lastRepoStatus;
      const rootBranch = projectRootBranches.get(project.id) ?? null;
      const worktreeBranchesKey = worktreeBranchesKeyFor(worktreesForProject, gitBranches);
      const foreignWorktreesKey = sameLineage ? cached.foreignWorktreesKey : foreignWorktreesKeyFor(project.normalizedPath, groupingSessions, allWorktreeByPath);
      const worktreeRanksKey = worktreeRanksKeyFor(activeSessions, worktreesForProject, sessionOrderRanks);
      if (
        cached
        && cached.project === project
        && sameSessions(cached.activeSessions, activeSessions)
        && sameSessions(cached.archivedSessions, archivedSessions)
        && sameSessions(cached.groupingSessions, groupingSessions)
        && cached.availableWorktrees === worktreesForProject
        && cached.rootBranch === rootBranch
        && cached.worktreeBranchesKey === worktreeBranchesKey
        && cached.foreignWorktreesKey === foreignWorktreesKey
        && cached.worktreeRanksKey === worktreeRanksKey
        && cached.isRepo === isRepo
        && cached.buildGroupedSessions === buildGroupedSessions
      ) {
        reusedSections += 1;
        nextCache.set(project.id, sameLineage && cached.sessionById === sessionById ? cached : { ...cached, activeSessions, archivedSessions, groupingSessions, sessionById, childrenMap, allWorktreeByPath });
        return cached.section;
      }

      rebuiltSections += 1;
      if (cached) {
        const reason = cached.project !== project ? 'project'
          : !sameSessions(cached.activeSessions, activeSessions) ? 'sessions'
          : !sameSessions(cached.archivedSessions, archivedSessions) ? 'archived'
          : !sameSessions(cached.groupingSessions, groupingSessions) ? 'lineage'
          : cached.availableWorktrees !== worktreesForProject ? 'worktrees'
          : cached.rootBranch !== rootBranch ? 'branch'
          : cached.worktreeBranchesKey !== worktreeBranchesKey ? 'worktreeBranches'
          : cached.foreignWorktreesKey !== foreignWorktreesKey ? 'foreignWorktrees'
          : cached.worktreeRanksKey !== worktreeRanksKey ? 'worktreeRanks'
          : cached.isRepo !== isRepo ? 'repo'
          : 'builder';
        streamPerfCount(`ui.sidebar.project_section.rebuilt_reason.${reason}`);
      }
      const groups = buildGroupedSessions(
        projectSessions ?? dedupeSessionsById([...activeSessions, ...archivedSessions]),
        project.normalizedPath,
        worktreesForProject,
        rootBranch,
        isRepo,
      );
      const section = { project, groups };
      nextCache.set(project.id, {
        project,
        activeSessions,
        archivedSessions,
        groupingSessions,
        availableWorktrees: worktreesForProject,
        rootBranch,
        worktreeBranchesKey,
        foreignWorktreesKey,
        worktreeRanksKey,
        isRepo,
        buildGroupedSessions,
        sessionById,
        childrenMap,
        allWorktreeByPath,
        section,
      });
      return section;
    });
    projectSectionCacheRef.current = nextCache;
    if (reusedSections > 0) streamPerfCount('ui.sidebar.project_section.reused', reusedSections);
    if (rebuiltSections > 0) streamPerfCount('ui.sidebar.project_section.rebuilt', rebuiltSections);
    return sections;
  }, [
    normalizedProjects,
    getSessionsForProject,
    getArchivedSessionsForProject,
    availableWorktreesByProject,
    projectRepoStatus,
    lastRepoStatus,
    buildGroupedSessions,
    getGroupingSessions,
    projectRootBranches,
    gitBranches,
    sessionOrderRanks,
    sessionById,
    childrenMap,
    allWorktreeByPath,
  ]);

  const flatSectionCacheRef = React.useRef<WeakMap<ProjectSection, ProjectSection>>(new WeakMap());
  const flatSectionsForRender = React.useMemo<ProjectSection[]>(() => {
    const cache = flatSectionCacheRef.current;
    return projectSections.map((section) => {
      const cached = cache.get(section);
      if (cached) return cached;

      const nonArchivedGroups = section.groups.filter((group) => !group.isArchivedBucket);
      const archivedGroups = section.groups.filter((group) => group.isArchivedBucket);
      const sessions = nonArchivedGroups.flatMap((group) => group.sessions);
      const folderScopes = nonArchivedGroups.flatMap((group) => getSessionFolderScopes(group));
      const rootGroup = nonArchivedGroups.find((group) => group.isMain) ?? null;

      const flatGroup: SessionGroup = {
        id: 'flat',
        label: rootGroup?.label ?? '',
        branch: rootGroup?.branch ?? null,
        description: rootGroup?.description ?? null,
        isMain: true,
        isArchivedBucket: false,
        worktree: null,
        directory: rootGroup?.directory ?? section.project.normalizedPath,
        folderScopeKey: rootGroup?.folderScopeKey ?? section.project.normalizedPath,
        folderScopes,
        sessions,
      };

      const flatSection: ProjectSection = {
        project: section.project,
        groups: [flatGroup, ...archivedGroups],
      };
      cache.set(section, flatSection);
      return flatSection;
    });
  }, [projectSections]);

  return { projectSections, flatSectionsForRender };
};
