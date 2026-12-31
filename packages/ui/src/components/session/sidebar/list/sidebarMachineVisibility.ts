import React from 'react';

import type { NodeMark } from '@/lib/locations/nodes-store';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { nodeIdOfLocation } from '@/lib/locations/location';
import type { RemoteSessionRef, RemoteSessionsByScope } from '@/lib/sessionFolders/remoteSessions';

export const NO_HIDDEN_MACHINE_IDS: ReadonlySet<string> = new Set();

export const hiddenSidebarMachineIds = (nodes: ReadonlyMap<string, NodeMark>): ReadonlySet<string> => {
  const hidden = new Set<string>();
  for (const node of nodes.values()) if (node.showInSidebar === false) hidden.add(node.id);
  return hidden.size === 0 ? NO_HIDDEN_MACHINE_IDS : hidden;
};

const NO_MACHINE_NODES: ReadonlyMap<string, NodeMark> = new Map();

export const visibleSidebarMachineNodes = (
  nodes: ReadonlyMap<string, NodeMark>,
  showOtherMachines: boolean,
  hiddenMachineIds: ReadonlySet<string>,
): ReadonlyMap<string, NodeMark> => {
  if (!showOtherMachines) return NO_MACHINE_NODES;
  if (hiddenMachineIds.size === 0) return nodes;
  const visible = new Map<string, NodeMark>();
  for (const [id, node] of nodes) if (!hiddenMachineIds.has(id)) visible.set(id, node);
  return visible;
};

export const hiddenSidebarMachineServerIds = (nodes: ReadonlyMap<string, NodeMark>, hiddenMachineIds: ReadonlySet<string>): ReadonlySet<string> => {
  const serverIds = new Set<string>();
  for (const id of hiddenMachineIds) {
    const serverId = nodes.get(id)?.serverId;
    if (serverId) serverIds.add(serverId);
  }
  return serverIds;
};

export const remoteSessionsWithoutHiddenMachines = (
  remoteSessions: RemoteSessionsByScope | undefined,
  hiddenServerIds: ReadonlySet<string>,
): RemoteSessionsByScope | undefined => {
  if (!remoteSessions || hiddenServerIds.size === 0) return remoteSessions;
  let changed = false;
  const byScope = new Map<string, ReadonlyMap<string, RemoteSessionRef>>();
  for (const [scope, refs] of remoteSessions) {
    const kept = new Map<string, RemoteSessionRef>();
    for (const [id, ref] of refs) {
      if (ref.serverId && hiddenServerIds.has(ref.serverId)) {
        changed = true;
        continue;
      }
      kept.set(id, ref);
    }
    if (kept.size > 0) byScope.set(scope, kept);
  }
  return changed ? byScope : remoteSessions;
};

export const isSidebarMachineDirectoryShown = (
  directory: string | null | undefined,
  showOtherMachines: boolean,
  hiddenMachineIds: ReadonlySet<string>,
): boolean => {
  const nodeId = nodeIdOfLocation(directory);
  return nodeId === null || (showOtherMachines && !hiddenMachineIds.has(nodeId));
};

export const useHiddenSidebarMachineIds = (): ReadonlySet<string> => {
  const signature = useNodesStore((state) => Array.from(state.nodes.values(), (node) => (node.showInSidebar === false ? node.id : '')).filter(Boolean).sort().join(','));
  return React.useMemo(() => (signature ? new Set(signature.split(',')) : NO_HIDDEN_MACHINE_IDS), [signature]);
};
