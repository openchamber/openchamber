import React from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { useConfigStore } from '@/stores/useConfigStore';
import { routingStoreForMachine, useRoutingStore } from '@/stores/useRoutingStore';
import { useUIStore } from '@/stores/useUIStore';
import { useOutboundProxyAvailability } from '@/hooks/useOutboundProxySetting';
import { useMcpSkillsFlagAvailability } from '@/hooks/useExperimentalFlagSetting';
import { isDesktopLocalOriginActive, isDesktopShell } from '@/lib/desktop';
import { useSettingsTarget } from './machine-target';
import type { SettingsRuntimeContext } from './metadata';

export interface SettingsSearchAvailabilityContext extends SettingsRuntimeContext {
  overviewFeatureAvailable?: boolean;
  voiceSettings?: Pick<ReturnType<typeof useConfigStore.getState>,
    'showMessageTTSButtons' | 'autoReadAloudEnabled' | 'voiceProvider' | 'dictationEnabled' | 'sttProvider'>;
  isDesktopLocalOrigin: boolean;
  isMac: boolean;
  isWindows: boolean;
  isLinux: boolean;
  outboundProxySupported?: boolean;
  mcpSkillsFlagSupported?: boolean;
  geminiModelAvailable?: boolean;
}

const useGeminiModelAvailability = (open: boolean): boolean => {
  const target = useSettingsTarget('opencode');
  const store = target.machine ? routingStoreForMachine(target.machine) : useRoutingStore;
  const active = open && target.available;
  React.useEffect(() => {
    if (active) void store.getState().load();
  }, [active, store]);
  const offered = useStore(store, (state) => state.available && state.classifier !== null && state.geminiModel !== null && !state.enterpriseMode);
  return active && offered;
};

export const useSettingsSearchAvailability = (runtime: SettingsRuntimeContext, open: boolean): SettingsSearchAvailabilityContext => {
  const overviewFeatureAvailable = useUIStore((state) => state.overviewFeatureAvailable);
  const voiceSettings = useConfigStore(useShallow((state) => ({
    showMessageTTSButtons: state.showMessageTTSButtons,
    autoReadAloudEnabled: state.autoReadAloudEnabled,
    voiceProvider: state.voiceProvider,
    dictationEnabled: state.dictationEnabled,
    sttProvider: state.sttProvider,
  })));
  const outboundProxySupported = useOutboundProxyAvailability();
  const mcpSkillsFlagSupported = useMcpSkillsFlagAvailability(open || runtime.isVSCode);
  const geminiModelAvailable = useGeminiModelAvailability(open && !runtime.isVSCode);
  return React.useMemo(() => {
    const platform = isDesktopShell() ? window.__OPENCHAMBER_PLATFORM__ : undefined;
    return {
      ...runtime,
      isDesktopLocalOrigin: isDesktopShell() && isDesktopLocalOriginActive(),
      isMac: platform === 'darwin',
      isWindows: platform === 'win32',
      isLinux: platform === 'linux',
      voiceSettings, overviewFeatureAvailable, outboundProxySupported, mcpSkillsFlagSupported, geminiModelAvailable,
    };
  }, [runtime, voiceSettings, overviewFeatureAvailable, outboundProxySupported, mcpSkillsFlagSupported, geminiModelAvailable]);
};
