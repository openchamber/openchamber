import type { SessionFoldersMap } from '@/stores/useSessionFoldersStore';
import type { ProjectSection } from './projects/sessionProjectRender';
import type { SessionSidebarTimelineEntry } from './sessionSidebarRowModel';
import { getSessionFolderScopes } from './sessions/sessionFolderIdentity';
import type { SessionRowOrderWork } from './sessions/sessionRowOrder';
import { DEFAULT_PIN_LIST } from '@/lib/sidebarSections';
import type { SessionGroup, WorktreePin } from './types';
import { collectSessionWorkInWork, projectsSessionRows, worktreeFolderMemberId } from './works/sidebarWorks';
import { getSessionWork } from '@/lib/sessionWorkMetadata';

export const worktreeForSection = (
  group: SessionGroup,
  scope: string | undefined,
  lanes: ReadonlyMap<string, string>,
  keepDone = false,
): SessionGroup => {
  if (!group.worktree || group.isMain || group.space) return group;
  const inWork = group.machine ? scope === `activity:section:${group.machine.nodeId}/work` : scope === 'activity:work';
  if (!inWork) return group;
  const listedSessions = group.sessions.filter((node) => lanes.has(node.session.id)
    || getSessionWork(node.session)?.state !== 'done'
    || collectSessionWorkInWork(node).length > 0);
  if (listedSessions.length === group.sessions.length) return group;
  return keepDone ? { ...group, navigationSessions: listedSessions } : { ...group, listedSessions };
};

export const isPinnedWorktreePlacement = (group: SessionGroup, scope: string | undefined): boolean => (
  scope === 'activity:pinned' || (scope?.startsWith('activity:section:') === true && group.worktree?.pinnedAt !== undefined)
);

export const registerSessionRowWorks = (sections: readonly ProjectSection[], works: Map<string, SessionRowOrderWork>, sessionRows: boolean): ReadonlyMap<string, WorktreePin> => {
  const pinByRootId = new Map<string, WorktreePin>();
  for (const section of sections) {
    for (const group of section.groups) {
      if (projectsSessionRows(group, sessionRows)) works.set(`${section.project.id}:${group.id}`, Object.freeze({ group, projectId: section.project.id }));
      if (group.isMain || group.space || group.isArchivedBucket || group.worktree?.pinnedAt === undefined) continue;
      const pin: WorktreePin = { directory: group.directory ?? group.worktree.path, list: group.worktree.pinList ?? DEFAULT_PIN_LIST };
      for (const { session } of group.sessions) pinByRootId.set(session.id, pin);
    }
  }
  return pinByRootId;
};

export const projectTimelineSessionFolders = (
  sections: readonly ProjectSection[],
  foldersMap: SessionFoldersMap,
  sessionRows: boolean | undefined,
  excluded: ReadonlySet<string> | undefined,
  timeEntries: readonly SessionSidebarTimelineEntry[],
  filedWorktrees: (section: ProjectSection) => ReadonlyMap<string, unknown>,
) => {
  const foldered = sections.flatMap((section) => {
    if (excluded?.has(section.project.id)) return [];
    const filed = sessionRows ? filedWorktrees(section) : undefined;
    return section.groups.flatMap((rootGroup) => {
      if (!rootGroup.isMain && (!projectsSessionRows(rootGroup, sessionRows === true)
        || filed?.has(worktreeFolderMemberId(rootGroup.directory) ?? ''))) return [];
      const hasFolders = getSessionFolderScopes(rootGroup).some(({ scopeKey }) => (foldersMap[scopeKey] ?? []).length > 0);
      return hasFolders ? [{ section, rootGroup }] : [];
    });
  });
  if (!sessionRows) return { foldered, entries: timeEntries };
  const folderMembers = new Set(foldered.flatMap(({ rootGroup }) => getSessionFolderScopes(rootGroup)
    .flatMap(({ scopeKey }) => (foldersMap[scopeKey] ?? []).flatMap((folder) => folder.sessionIds))));
  const entries = timeEntries.filter((entry) => entry.kind !== 'session' || !folderMembers.has(entry.item.node.session.id));
  return { foldered, entries };
};
