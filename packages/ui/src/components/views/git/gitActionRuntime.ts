import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { useGitStore } from '@/stores/useGitStore';

export type StatusGitAPI = Parameters<ReturnType<typeof useGitStore.getState>['fetchStatus']>[1];

export const captureGitActionRuntime = (directory: string, git: StatusGitAPI) => {
  const isCurrentVisit = captureRuntimeInstance();
  const runtimeKey = getRuntimeKey();
  return {
    isCurrentVisit,
    reconcileIfReturned: () => {
      if (!isCurrentVisit() && getRuntimeKey() === runtimeKey) {
        void useGitStore.getState().fetchStatus(directory, git, { force: true }).catch(() => undefined);
      }
    },
  };
};
