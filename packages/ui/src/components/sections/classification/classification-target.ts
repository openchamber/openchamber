import React from 'react';
import { useStore } from 'zustand';
import { routingStoreForMachine, useRoutingStore } from '@/stores/useRoutingStore';

export const ClassificationTarget = React.createContext<{ store: typeof useRoutingStore; directory?: string }>({ store: useRoutingStore });

export function useClassificationTarget(nodeId: string | null, directory: string | null): React.ContextType<typeof ClassificationTarget> {
  const store = nodeId ? routingStoreForMachine(nodeId) : useRoutingStore;
  return React.useMemo(() => ({ store, directory: nodeId && directory ? directory : undefined }), [store, nodeId, directory]);
}

export function useClassificationStore<T>(select: (state: ReturnType<typeof useRoutingStore.getState>) => T) {
  return useStore(React.useContext(ClassificationTarget).store, select);
}
