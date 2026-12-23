import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { useChatsRoot } from '@/hooks/useChatsRoot';
import { getChatsRootFromDirectory, isChatDirectoryPath } from '@/lib/chatDirectories';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { isVSCodeWithoutWorkspace } from '@/lib/vscodeBootstrap';
import type { SessionGroup } from '../types';
import { normalizePath } from '../utils';
import type { MachineSidebar } from './machineProjects';
import { buildActiveSessionNode, listedAsRoot, type useSessionProjectCollection } from './sessionCollection';

type Collection = Pick<ReturnType<typeof useSessionProjectCollection>, 'chatSessions' | 'childrenMap' | 'nestedSessionIds' | 'archivedSessions'>;

const NO_MACHINE_CHATS: ReadonlyMap<string, SessionGroup> = new Map();

export const useSidebarChatGroups = ({ collection, separateMachines, showSubagentSessions, isVSCode, showInlineArchived }: {
  collection: Collection;
  separateMachines: readonly MachineSidebar[];
  showSubagentSessions: boolean;
  isVSCode: boolean;
  showInlineArchived: boolean;
}) => {
  const { t } = useI18n();
  const knownChatsRoot = useChatsRoot();
  const { chatSessions, childrenMap, nestedSessionIds, archivedSessions } = collection;
  const { chatGroup, machineChatGroups } = React.useMemo(() => {
    if (isVSCode && !isVSCodeWithoutWorkspace()) return { chatGroup: null, machineChatGroups: NO_MACHINE_CHATS };
    const groupOf = (sessions: readonly Session[], knownRoot: string | null): SessionGroup | null => {
      const chatsRoot = knownRoot ?? sessions.map((session) => getChatsRootFromDirectory(session.directory)).find(Boolean) ?? null;
      if (!chatsRoot) return null;
      const folderScopes = Array.from(new Set([
        chatsRoot,
        ...sessions.flatMap((session) => [getChatsRootFromDirectory(session.directory), normalizePath(session.directory ?? null)]),
      ])).filter((directory): directory is string => Boolean(directory))
        .map((directory) => ({ scopeKey: directory, directory }));
      return {
        id: 'managed-chats',
        label: '',
        branch: null,
        description: null,
        isMain: true,
        worktree: null,
        directory: chatsRoot,
        folderScopeKey: chatsRoot,
        folderScopes,
        draftTarget: 'chat',
        sessions: sessions
          .filter((session) => !session.time?.archived && listedAsRoot(session, nestedSessionIds, showSubagentSessions))
          .map((session) => buildActiveSessionNode(childrenMap, session)),
      };
    };
    if (separateMachines.length === 0) return { chatGroup: groupOf(chatSessions, knownChatsRoot), machineChatGroups: NO_MACHINE_CHATS };
    const byMachine = new Map(separateMachines.map(({ nodeId }): [string, Session[]] => [nodeId, []]));
    const others: Session[] = [];
    for (const session of chatSessions) (byMachine.get(nodeIdOfLocation(session.directory) ?? '') ?? others).push(session);
    return {
      chatGroup: groupOf(others, knownChatsRoot),
      machineChatGroups: new Map([...byMachine].flatMap(([nodeId, sessions]): [string, SessionGroup][] => {
        const group = groupOf(sessions, null);
        return group && group.sessions.length > 0 ? [[nodeId, group]] : [];
      })),
    };
  }, [chatSessions, childrenMap, isVSCode, knownChatsRoot, nestedSessionIds, separateMachines, showSubagentSessions]);
  const archivedChatGroup = React.useMemo<SessionGroup | null>(() => {
    if (!chatGroup || !isVSCode || !showInlineArchived) return null;
    const sessions = archivedSessions
      .filter((session) => isChatDirectoryPath(session.directory) && !session.parentID)
      .map((session) => ({ session, children: [], worktree: null }));
    if (sessions.length === 0) return null;
    return { ...chatGroup, id: 'managed-chats-archived', label: t('sessions.sidebar.grouping.archived'), isMain: false, isArchivedBucket: true, directory: null, folderScopeKey: null, sessions, folderScopes: [] };
  }, [archivedSessions, chatGroup, isVSCode, showInlineArchived, t]);
  return { chatGroup, archivedChatGroup, machineChatGroups };
};
