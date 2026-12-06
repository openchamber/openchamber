import path from 'node:path';
import type { MachineSessions, SessionFolder, StoredFolderSnapshot } from '../../session-folders/contracts.js';
import type { IndexedSession, SessionIndexChange, SessionIndexState } from '../../session-index/index.js';
import type { ItemBody } from '../contracts.js';
import { jsonItem } from './support.js';

export const MACHINE_SESSIONS_COMPONENT = 'sessions';

export type MachineSessionsIndex = {
  state: () => SessionIndexState;
  entries: () => Iterable<IndexedSession>;
  subscribe: (listener: (change?: SessionIndexChange) => void) => () => void;
};

export type MachineIdentity = () => Promise<MachineSessions['machine']>;
export type ProjectWorktrees = (directory: string) => Promise<readonly string[]>;

export const machineSessionsItem = (value: MachineSessions): ItemBody => jsonItem({
  machine: { name: value.machine.name, serverId: value.machine.serverId },
  sessions: Object.fromEntries(Object.entries(value.sessions).map(([id, { title, pin }]) => [id, { title, pin: pin && { at: pin.at, list: pin.list } }])),
});

const isInside = (root: string, directory: string) => {
  const relative = path.relative(root, directory);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

export const ownFolderMembers = (folders: readonly SessionFolder[], deviceId: string) => new Set(folders.flatMap((folder) => (
  folder.sessionIds.filter((id) => (folder.sessionSources?.[id] ?? deviceId) === deviceId)
)));

export const ownMachineSessions = async (
  snapshot: StoredFolderSnapshot,
  directories: readonly string[],
  entries: Iterable<IndexedSession>,
  deviceId: string,
  machine: MachineSessions['machine'],
  worktreesOf: ProjectWorktrees,
): Promise<Map<string, MachineSessions>> => {
  const members = new Map(directories.map((directory) => [directory, ownFolderMembers(snapshot.foldersMap[directory] ?? [], deviceId)]));
  const byDirectory = new Map<string, Map<string, MachineSessions['sessions'][string]>>();
  const visible = [...entries].filter((entry) => !entry.parentID && !entry.hidden && entry.archived === null);
  const pinnedEntries = visible.filter((entry) => entry.pin && entry.directory);
  const worktrees = new Map(await Promise.all(directories
    .filter((directory) => pinnedEntries.some((entry) => !isInside(directory, entry.directory)))
    .map(async (directory) => [directory, await worktreesOf(directory)] as const)));
  for (const entry of visible) {
    for (const directory of directories) {
      const filed = members.get(directory)?.has(entry.id) === true;
      const pinned = entry.pin !== null && (filed || Boolean(entry.directory && (isInside(directory, entry.directory)
        || worktrees.get(directory)?.some((worktree) => isInside(worktree, entry.directory)))));
      if (!filed && !pinned) continue;
      const sessions = byDirectory.get(directory) ?? new Map();
      sessions.set(entry.id, { title: entry.title, pin: pinned ? entry.pin : null });
      byDirectory.set(directory, sessions);
    }
  }
  return new Map([...byDirectory].map(([directory, sessions]) => [directory, { machine, sessions: Object.fromEntries(sessions) }]));
};
