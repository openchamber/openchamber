import type { Session } from '@/lib/opencode/model';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { DEFAULT_PIN_LIST } from '@/lib/sidebarSections';
import { getSessionPinList } from '@/lib/sessionPins';
import type { SessionFoldersMap } from '@/stores/useSessionFoldersStore';
import type { SessionDraft } from '@/stores/useSessionDraftsStore';
import type { ProjectSection } from '../projects/sessionProjectRender';
import type { SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import { getSessionFolderScopes } from '../sessions/sessionFolderIdentity';
import type { SessionNode } from '../types';
import { projectsSessionRows, type SidebarFolderMembership, type SidebarWorkRef } from '../works/sidebarWorks';

export const retainsSectionWorktree = (sessionRows: boolean, ref: Extract<SidebarWorkRef, { kind: 'group' }>): boolean => {
  if (!projectsSessionRows(ref.group, sessionRows)) return true;
  const worktree = ref.group.worktree;
  const pin = worktree?.pinList ?? DEFAULT_PIN_LIST;
  return worktree?.pinnedAt !== undefined && pin !== DEFAULT_PIN_LIST && ref.group.sessions.every(({ session }) => {
    const sessionPin = getSessionPinList(session);
    return sessionPin !== null && sessionPin !== pin;
  });
};

export const matchesProjectedSection = (sessionRows: boolean, ref: SidebarWorkRef, pins: readonly string[]): boolean => {
  if (ref.kind !== 'group' || !projectsSessionRows(ref.group, sessionRows)) return true;
  const pin = ref.group.worktree?.pinList;
  return pin !== undefined && pins.includes(pin);
};

export const collectTimelineFolderNodes = (
  sections: readonly ProjectSection[],
  folders: ReadonlyMap<string, SidebarFolderMembership>,
  sessionRows: boolean,
): SessionNode[] => sections.flatMap(({ project, groups }) => groups.flatMap((group) => (
  group.isMain || projectsSessionRows(group, sessionRows)
    ? group.sessions.filter(({ session }) => folders.get(session.id)?.projectId === project.id)
    : []
)));

export const projectDefaultPins = (
  sessionRows: boolean,
  orderedSessions: readonly Session[],
  groupWorks: readonly Extract<SidebarWorkRef, { kind: 'group' }>[],
  isPinnedRoot: (session: Session) => boolean,
  sessionRef: (session: Session) => SidebarWorkRef,
): SidebarWorkRef[] => {
  const sessions = orderedSessions.filter((session) => {
    if (!isPinnedRoot(session)) return false;
    const pinList = getSessionPinList(session);
    return pinList === DEFAULT_PIN_LIST || (pinList === null && !isChatDirectoryPath(session.directory));
  });
  const worktrees = groupWorks
    .filter((ref) => ref.group.worktree?.pinnedAt !== undefined && (ref.group.worktree.pinList ?? DEFAULT_PIN_LIST) === DEFAULT_PIN_LIST)
    .sort((left, right) => (right.group.worktree?.pinnedAt ?? 0) - (left.group.worktree?.pinnedAt ?? 0));
  return projectPinnedSessionRows(sessionRows, sessions, worktrees, sessionRef);
};

export const projectPinnedSessionRows = (
  sessionRows: boolean,
  sessions: readonly Session[],
  worktrees: readonly Extract<SidebarWorkRef, { kind: 'group' }>[],
  sessionRef: (session: Session) => SidebarWorkRef,
): SidebarWorkRef[] => {
  const pins: SidebarWorkRef[] = sessionRows
    ? worktrees.flatMap((ref): SidebarWorkRef[] => {
      if (!projectsSessionRows(ref.group, sessionRows)) return [ref];
      const eligible = ref.group.sessions.filter((node) => (getSessionPinList(node.session) ?? DEFAULT_PIN_LIST) === DEFAULT_PIN_LIST);
      return eligible.length > 0 ? eligible.map((node) => sessionRef(node.session)) : [ref];
    })
    : [...worktrees];
  return [...new Map([...sessions.map(sessionRef), ...pins].map((ref) => [ref.key, ref])).values()];
};

export const addSessionFolderMembership = (
  byMember: Map<string, SidebarFolderMembership>,
  sections: readonly ProjectSection[],
  foldersMap: SessionFoldersMap,
  sessionRows: boolean,
): Map<string, SidebarFolderMembership> => {
  if (sessionRows) for (const section of sections) {
    for (const group of section.groups) {
      if (!projectsSessionRows(group, sessionRows)) continue;
      for (const { scopeKey } of getSessionFolderScopes(group)) {
        for (const folder of foldersMap[scopeKey] ?? []) {
          for (const memberId of folder.sessionIds) {
            if (!byMember.has(memberId)) byMember.set(memberId, { folderId: folder.id, projectId: section.project.id });
          }
        }
      }
    }
  }
  return byMember;
};

export const projectSessionRowDrafts = (
  sessionRows: boolean,
  works: readonly Extract<SidebarWorkRef, { kind: 'group' }>[],
  drafts: ReadonlyMap<string, readonly SessionDraft[]>,
  claimedProject: (projectId: string) => boolean,
  inFolder: (ref: SidebarWorkRef) => boolean,
  listed: ReadonlySet<string>,
): SessionSidebarWorkEntry[] => sessionRows ? works.flatMap((ref): SessionSidebarWorkEntry[] => (
  projectsSessionRows(ref.group, sessionRows) && !claimedProject(ref.projectId) && !inFolder(ref) && !listed.has(ref.key)
    ? (drafts.get(ref.key) ?? []).map((draft) => ({ kind: 'draft', draft, projectId: ref.projectId }))
    : []
)) : [];
