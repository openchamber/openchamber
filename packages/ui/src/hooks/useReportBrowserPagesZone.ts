import React from 'react';

import { useZoneHostsStore } from '@/components/layout/zoneHosts';
import type { ContextZone } from '@/lib/workspace/zones';

export const useReportBrowserPagesZone = (zone: ContextZone | null): void => {
  React.useLayoutEffect(() => {
    useZoneHostsStore.setState({ browserPagesZone: zone });
    return () => useZoneHostsStore.setState({ browserPagesZone: null });
  }, [zone]);
};
