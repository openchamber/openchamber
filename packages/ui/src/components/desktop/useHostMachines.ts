import React from 'react';
import { machineOfHost } from '@/components/sections/machines/machine-rows';
import { useMachineList } from '@/hooks/useMachineList';
import type { DesktopHost } from '@/lib/desktopHosts';

export function useHostMachines(enabled: boolean) {
  const { machines, localActivity } = useMachineList(enabled);
  const lookup = React.useCallback((host: DesktopHost) => machineOfHost(machines?.filter((machine) => machine.linked) ?? [], host) ?? null, [machines]);
  return { lookup, localActivity };
}
