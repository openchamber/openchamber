import React from 'react';

import { useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';

export const useMachines = (): NodeMark[] => {
  const nodes = useNodesStore((state) => state.nodes);
  return React.useMemo(() => Array.from(nodes.values()).sort((left, right) => left.name.localeCompare(right.name)), [nodes]);
};
