import { getChatsRootFromDirectory } from '@/lib/chatDirectories';
import type { SessionGroup, SessionGroupFolderScope } from '../types';
import { normalizePath } from '../utils';
import type { Session } from '@/lib/opencode/model';
import type { DirectoryOwner } from './sessionOwnership';

export const getSessionFolderIdentityKey = (scopeKey: string, folderId: string): string => (
  `${scopeKey}\u0000${folderId}`
);

export const getSessionDragId = (dragKey: string): string => `session-drag:${dragKey}`;

export const getSessionFolderDropId = (scopeKey: string, folderId: string): string => (
  `folder-drop:${getSessionFolderIdentityKey(scopeKey, folderId)}`
);

export const getSessionFolderOwnerKey = (
  projectId: string | null | undefined,
  directory: string | null | undefined,
): string | null => projectId ?? getChatsRootFromDirectory(directory) ?? normalizePath(directory ?? null);

export const getAuthoritativeSessionFolderOwnerKey = (
  session: Session,
  owner: DirectoryOwner | undefined,
): string | null => {
  if (owner) return getSessionFolderOwnerKey(owner.projectId, owner.scopeDirectory);
  const chatsRoot = getChatsRootFromDirectory(session.directory);
  return chatsRoot ? getSessionFolderOwnerKey(null, chatsRoot) : null;
};

const WORK_FOLDER_OWNER_PREFIX = 'work:';

export const getWorkFolderOwnerKey = (directory: string): string => `${WORK_FOLDER_OWNER_PREFIX}${directory}`;

export const getGroupFolderOwnerKey = (
  projectId: string | null | undefined,
  group: Pick<SessionGroup, 'isMain' | 'isArchivedBucket' | 'directory' | 'worktree' | 'space' | 'machine'>,
): string | null => {
  const directory = normalizePath(group.directory ?? null);
  return !group.isMain && !group.isArchivedBucket && (group.worktree !== null || group.space || group.machine) && directory
    ? getWorkFolderOwnerKey(directory)
    : getSessionFolderOwnerKey(projectId, group.directory);
};

const isMachineCheckoutOwner = (owner: DirectoryOwner): boolean => (
  owner.kind === 'node' && (!owner.checkoutDirectory || owner.scopeDirectory === owner.checkoutDirectory)
);

export const resolveSessionFolderOwnerKey = (
  session: Session,
  owner: DirectoryOwner | undefined,
  isRunLane: boolean,
): string | null => (
  owner && owner.kind !== 'project' && !isRunLane && !isMachineCheckoutOwner(owner)
    ? getWorkFolderOwnerKey(owner.scopeDirectory)
    : getAuthoritativeSessionFolderOwnerKey(session, owner)
);

export const createFolderOwnerKeys = (
  ownerById: ReadonlyMap<string, DirectoryOwner>,
  runKeyBySessionId: ReadonlyMap<string, string>,
): ((session: Session) => string | null) => {
  const known = new Map<Session, string | null>();
  return (session) => {
    let ownerKey = known.get(session);
    if (ownerKey === undefined) {
      ownerKey = resolveSessionFolderOwnerKey(session, ownerById.get(session.id), runKeyBySessionId.has(session.id));
      known.set(session, ownerKey);
    }
    return ownerKey;
  };
};

export const getWorkFolderScope = (ownerKey: string | null | undefined): string | null => (
  ownerKey?.startsWith(WORK_FOLDER_OWNER_PREFIX) ? ownerKey.slice(WORK_FOLDER_OWNER_PREFIX.length) : null
);

export const getSessionFolderScopes = (
  group: Pick<SessionGroup, 'folderScopes' | 'folderScopeKey' | 'directory'>,
): SessionGroupFolderScope[] => {
  if (group.folderScopes && group.folderScopes.length > 0) return group.folderScopes;
  const scopeKey = group.folderScopeKey ?? normalizePath(group.directory ?? null);
  return scopeKey ? [{ scopeKey, directory: group.directory }] : [];
};

export const isArchivedFolderScope = (scopeKey: string): boolean => scopeKey.startsWith('__archived__:');
