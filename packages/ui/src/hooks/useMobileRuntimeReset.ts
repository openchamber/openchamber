import React from 'react';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { logMobileConnectEvent } from '@/apps/mobileConnections';
import { isSameDevice, reconnectAppForTransportSwitch, resetAppForRuntimeEndpointChange } from '@/apps/runtimeEndpointReset';

export const useMobileRuntimeReset = (): void => {
  React.useLayoutEffect(() => subscribeRuntimeEndpointChanged((detail) => {
    logMobileConnectEvent('endpoint:changed', {
      runtimeKey: detail.runtimeKey || 'none',
      previousRuntimeKey: detail.previousRuntimeKey || 'none',
      connected: Boolean(detail.apiBaseUrl),
    });
    if (isSameDevice(detail)) reconnectAppForTransportSwitch();
    else resetAppForRuntimeEndpointChange(detail);
  }), []);
};
