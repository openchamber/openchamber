import { create } from 'zustand';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

export const useAppliedHostSettingsStore = create<{ isCurrent: () => boolean }>(() => ({ isCurrent: () => false }));

export const areHostSettingsApplied = (): boolean => useAppliedHostSettingsStore.getState().isCurrent();

export const markHostSettingsApplied = (): void => {
  if (!areHostSettingsApplied()) useAppliedHostSettingsStore.setState({ isCurrent: captureRuntimeInstance() });
};
