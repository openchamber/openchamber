import React from 'react';

import type { NodeMark } from '@/lib/locations/nodes-store';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { nodeIdOfLocation } from '@/lib/locations/location';

export const NO_HIDDEN_MACHINE_IDS: ReadonlySet<string> = new Set();

export const hiddenSidebarMachineIds = (nodes: ReadonlyMap<string, NodeMark>): ReadonlySet<string> => {
  const hidden = new Set<string>();
  for (const node of nodes.values()) if (node.showInSidebar === false) hidden.add(node.id);
  return hidden.size === 0 ? NO_HIDDEN_MACHINE_IDS : hidden;
};

export const visibleSidebarMachineNodes = (
  nodes: ReadonlyMap<string, NodeMark>,
  showOtherMachines: boolean,
): ReadonlyMap<string, NodeMark> => {
  if (!showOtherMachines) return nodes;
  const visible = new Map<string, NodeMark>();
  for (const [id, node] of nodes) if (node.showInSidebar !== false) visible.set(id, node);
  return visible;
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
