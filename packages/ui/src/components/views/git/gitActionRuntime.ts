import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { useGitStore } from '@/stores/useGitStore';

export type StatusGitAPI = Parameters<ReturnType<typeof useGitStore.getState>['fetchStatus']>[1];
export type InVisit = <T>(step: Promise<T>) => Promise<T>;

export const captureGitActionRuntime = (directory: string, git: StatusGitAPI) => {
  const isCurrentVisit = captureRuntimeInstance();
  const runtimeKey = getRuntimeKey();
  const runtime = {
    isCurrentVisit,
    reconcileIfReturned: () => {
      if (!isCurrentVisit() && getRuntimeKey() === runtimeKey) {
        void useGitStore.getState().fetchStatus(directory, git, { force: true }).catch(() => undefined);
      }
    },
    inVisit: <T,>(step: Promise<T>): Promise<T> => step.finally(() => {
      if (!isCurrentVisit()) {
        runtime.reconcileIfReturned();
        return new Promise(() => {});
      }
    }),
  };
  return runtime;
};
