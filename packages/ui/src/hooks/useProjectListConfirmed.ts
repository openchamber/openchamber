import { useProjectsStore } from '@/stores/useProjectsStore';

export const useProjectListConfirmed = (): boolean => (
  useProjectsStore((state) => state.hasServerSnapshot && !state.serverSnapshotFailed)
);
