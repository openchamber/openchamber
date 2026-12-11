import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { useGitStore } from '@/stores/useGitStore';

export type StatusGitAPI = Parameters<ReturnType<typeof useGitStore.getState>['fetchStatus']>[1];

export const captureGitActionRuntime = (directory: string, git: StatusGitAPI): ((wrote: boolean) => boolean) => {
  const isCurrentRuntime = captureRuntimeInstance();
  const runtimeKey = getRuntimeKey();
  return (wrote) => {
    if (isCurrentRuntime()) return true;
    if (wrote && getRuntimeKey() === runtimeKey) void useGitStore.getState().fetchStatus(directory, git, { force: true });
    return false;
  };
};
