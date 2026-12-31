import React from 'react';

import { isVSCodeRuntime, isWebRuntime } from '@/lib/desktop';
import { useDeviceInfo } from '@/lib/device';
import type { SettingsRuntimeContext } from '@/lib/settings/metadata';
import { useEnterpriseMode, useEnterprisePolicyStore, useJevBlockedByEnterprise } from '@/stores/useEnterprisePolicyStore';
import { useAccountsAvailable } from '@/stores/useOpenChamberAccountStore';
import { useUIStore } from '@/stores/useUIStore';

export function useSettingsRuntimeContext(isDesktop: boolean, isMobile: boolean): SettingsRuntimeContext {
  const { isTablet } = useDeviceInfo();
  const routingAvailable = useUIStore((state) => state.routingFeatureAvailable);
  const enterpriseMode = useEnterpriseMode();
  const jevBlockedByEnterprise = useJevBlockedByEnterprise();
  const accountsAvailable = useAccountsAvailable();
  const remoteMachines = useEnterprisePolicyStore((state) => state.remoteMachines);
  const devicesBlocked = useEnterprisePolicyStore((state) => state.devicesBlocked);
  const policyKnown = useEnterprisePolicyStore((state) => state.status === 'known');
  return React.useMemo(() => ({
    isVSCode: isVSCodeRuntime(),
    isWeb: !isDesktop && isWebRuntime(),
    isDesktop,
    isMobile,
    isTablet,
    routingAvailable,
    enterpriseMode,
    jevBlockedByEnterprise,
    accountsAvailable,
    remoteMachines,
    devicesBlocked,
    policyKnown,
  }), [isDesktop, isMobile, isTablet, routingAvailable, enterpriseMode, jevBlockedByEnterprise, accountsAvailable, remoteMachines, devicesBlocked, policyKnown]);
}
