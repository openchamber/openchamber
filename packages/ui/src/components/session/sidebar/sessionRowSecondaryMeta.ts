import type { Session } from '@/lib/opencode/model';
import { nodeIdOfLocation } from '@/lib/locations/location';
import type { NodeMark } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import type { SessionSidebarActivityItem } from './sessionSidebarRowModel';
import type { DirectoryOwner } from './sessions/sessionOwnership';
import type { SessionGroup, SessionNode } from './types';
import { namedBranch } from './utils';

type MachineNodesMap = ReadonlyMap<string, Pick<NodeMark, 'reach' | 'serverId'> & { name?: string }> | undefined;

type GroupSecondaryMetaOptions = {
  secondaryMeta: SessionSidebarActivityItem['secondaryMeta'];
  getSecondaryMeta?: (sessionId: string, node?: SessionNode, isRoot?: boolean) => SessionSidebarActivityItem['secondaryMeta'];
};

const createGroupSecondaryMeta = ({
  targetDirectory,
  rootBranch,
  detailedWorks,
  sessionById,
  sessionOwnerById,
  machineNodes,
}: {
  targetDirectory: string | null;
  rootBranch: string | null | undefined;
  detailedWorks: boolean;
  sessionById: ReadonlyMap<string, Session>;
  sessionOwnerById: ReadonlyMap<string, DirectoryOwner>;
  machineNodes: MachineNodesMap;
}) => (sessionId: string, node?: SessionNode, isRoot = true): SessionSidebarActivityItem['secondaryMeta'] => {
  const session = node?.session ?? sessionById.get(sessionId);
  const nodeId = nodeIdOfLocation(session?.directory);
  if (nodeId) {
    return { branchLabel: null, machineName: machineNodes?.get(nodeId)?.name || null, place: 'machine' };
  }
  if (!detailedWorks || !rootBranch) return null;
  if (isRoot) return { branchLabel: rootBranch };
  if (node?.worktree) return null;
  const targetDir = normalizePath(targetDirectory);
  const ownerScope = normalizePath(sessionOwnerById.get(sessionId)?.scopeDirectory ?? null);
  if (targetDir && ownerScope && ownerScope !== targetDir) return null;
  const sessionDir = normalizePath(session?.directory ?? null);
  if (targetDir && sessionDir && sessionDir !== targetDir && !sessionDir.startsWith(`${targetDir}/`)) return null;
  if (session?.parentID && sessionDir === targetDir) return null;
  const branchLabel = namedBranch(rootBranch);
  return branchLabel ? { branchLabel } : null;
};

export const resolveGroupSecondaryMetaOptions = ({
  group,
  detailedWorks,
  sessionById,
  sessionOwnerById,
  machineNodes,
}: {
  group: Pick<SessionGroup, 'machine' | 'directory' | 'branch'>;
  detailedWorks: boolean;
  sessionById: ReadonlyMap<string, Session>;
  sessionOwnerById: ReadonlyMap<string, DirectoryOwner>;
  machineNodes: MachineNodesMap;
}): GroupSecondaryMetaOptions => ({
  secondaryMeta: detailedWorks && group.branch ? { branchLabel: group.branch } : null,
  getSecondaryMeta: group.machine ? undefined : createGroupSecondaryMeta({
    targetDirectory: group.directory, rootBranch: group.branch, detailedWorks, sessionById, sessionOwnerById, machineNodes,
  }),
});

export const createRunSubtreeSecondaryMeta = (
  items: readonly SessionSidebarActivityItem[],
): ((sessionId: string) => SessionSidebarActivityItem['secondaryMeta']) => {
  const itemBySessionId = new Map<string, SessionSidebarActivityItem>();
  const registerSubtree = (item: SessionSidebarActivityItem, current: SessionNode): void => {
    itemBySessionId.set(current.session.id, item);
    for (const child of current.children) registerSubtree(item, child);
  };
  for (const item of items) registerSubtree(item, item.node);
  return (sessionId: string) => {
    const item = itemBySessionId.get(sessionId);
    if (!item) return null;
    return item.getSecondaryMeta ? item.getSecondaryMeta(sessionId) : item.secondaryMeta;
  };
};
