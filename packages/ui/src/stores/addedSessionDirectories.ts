import type { Session } from '@/lib/opencode/model';
import { nodeIdOfLocation, spaceIdOfLocation } from '@/lib/locations/location';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { isCompleteLoadYoungerThan, refreshGlobalSessions, refreshGlobalSessionsForDirectories, useGlobalSessionsStore } from './useGlobalSessionsStore';

const COVERED_BY_COMPLETE_LOAD_MS = 60_000;

export const refreshAddedSessionDirectories = async (directories: readonly string[], fallbackActive?: Session[]): Promise<void> => {
  const isCurrent = captureRuntimeInstance();
  if (useGlobalSessionsStore.getState().status === 'loading') await refreshGlobalSessions(fallbackActive);
  if (!isCurrent()) return;
  const unread = isCompleteLoadYoungerThan(COVERED_BY_COMPLETE_LOAD_MS)
    ? directories.filter((directory) => spaceIdOfLocation(directory) !== null || nodeIdOfLocation(directory) !== null)
    : directories;
  if (unread.length > 0) await refreshGlobalSessionsForDirectories(unread, fallbackActive);
};
