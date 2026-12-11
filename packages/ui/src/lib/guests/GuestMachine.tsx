import React from 'react';

import { GuestMachineContext } from './machine-scope-context.ts';
import { useMachineGuestsWatch } from './machine-store.ts';

export const GuestMachine: React.FC<{ nodeId: string | null; children: React.ReactNode }> = ({ nodeId, children }) => {
  useMachineGuestsWatch(nodeId);
  return <GuestMachineContext.Provider value={nodeId}>{children}</GuestMachineContext.Provider>;
};
