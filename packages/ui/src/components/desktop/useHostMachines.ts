import React from 'react';
import { useMachineList } from '@/hooks/useMachineList';
import type { DesktopHost } from '@/lib/desktopHosts';

export function useHostMachines(enabled: boolean) {
  const { machines } = useMachineList(enabled);
  return React.useCallback((host: DesktopHost) => machines?.find((machine) => machine.linked && (
    machine.id === host.nodeId
    || (host.serverId !== undefined && machine.serverId === host.serverId)
    || (host.relay !== undefined && machine.serverId === host.relay.serverId)
  )) ?? null, [machines]);
}
