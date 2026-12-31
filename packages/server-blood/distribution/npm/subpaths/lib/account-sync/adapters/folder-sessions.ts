import { binding } from '../../../native.js';
import { isInsideOrSameDirectory } from '../../git/repository-paths.js';
import { jsonItem } from './support.js';
import type * as Folders from '../../../../contracts/lib/account-sync/adapters/folder-sessions.js';
import type { IndexedSession } from '../../../../contracts/lib/session-index/index.js';

export const MACHINE_SESSIONS_COMPONENT = 'sessions';
export const machineSessionsItem: typeof Folders.machineSessionsItem = ({ machine, sessions }) => jsonItem({
  machine: { name: machine.name, serverId: machine.serverId },
  sessions: Object.fromEntries(Object.entries(sessions).map(([id, { title, pin }]) =>
    [id, { title, pin: pin && { at: pin.at, list: pin.list } }])),
});
export const ownFolderMembers = binding<typeof Folders.ownFolderMembers>('account.folderMembers');
const visible = binding<(entries: IndexedSession[]) => IndexedSession[]>('account.folderVisible');
const outside = binding<(entries: IndexedSession[], root: string, inside: typeof isInsideOrSameDirectory) =>
  boolean>('account.folderPins');
const collect = binding<(entries: IndexedSession[], members: Map<string, Set<string>>, trees: Map<string, readonly string[]>,
  machine: Parameters<typeof Folders.ownMachineSessions>[4], inside: typeof isInsideOrSameDirectory) =>
  Awaited<ReturnType<typeof Folders.ownMachineSessions>>>('account.folderSessions');
export const ownMachineSessions: typeof Folders.ownMachineSessions = async (snapshot, roots, entries, device, machine, trees) => {
  const members = new Map(roots.map(root => [root, ownFolderMembers(snapshot.foldersMap[root] ?? [], device)]));
  const rows = visible([...entries]);
  const external = roots.filter(root => outside(rows, root, isInsideOrSameDirectory));
  const resolved = await Promise.all(external.map(async root => [root, await trees(root)] as const));
  return collect(rows, members, new Map(resolved), machine, isInsideOrSameDirectory);
};
