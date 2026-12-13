import React from 'react';
import type { DesktopHost } from '@/lib/desktopHosts';
import type { Machine } from '@/lib/locations/nodes-api';

export const useRefreshStaleWindows = (machines: readonly Machine[] | null, hosts: readonly DesktopHost[], refresh: (() => void) | undefined) => {
  const stale = machines !== null && hosts.some((host) => host.nodeId && !machines.some((machine) => machine.id === host.nodeId));
  React.useEffect(() => {
    if (stale) refresh?.();
  }, [machines, refresh, stale]);
};
