import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { getRuntimeKey } from '@/lib/runtime-switch';
import { getSafeStorage } from '@/stores/utils/safeStorage';

type McpSwitchModeState = { runtimeOnlyByInstance: Record<string, boolean> };

export const useMcpSwitchModeStore = create<McpSwitchModeState>()(
  persist(
    (): McpSwitchModeState => ({ runtimeOnlyByInstance: {} }),
    { name: 'mcp-switch-mode-store', storage: createJSONStorage(() => getSafeStorage()) },
  ),
);

export const selectMcpSwitchRuntimeOnly = (state: McpSwitchModeState): boolean => (
  state.runtimeOnlyByInstance[getRuntimeKey()] ?? false
);

export const readMcpSwitchRuntimeOnly = (): boolean => selectMcpSwitchRuntimeOnly(useMcpSwitchModeStore.getState());

export const writeMcpSwitchRuntimeOnly = (runtimeOnly: boolean): void => {
  useMcpSwitchModeStore.setState((state) => ({
    runtimeOnlyByInstance: { ...state.runtimeOnlyByInstance, [getRuntimeKey()]: runtimeOnly },
  }));
};
