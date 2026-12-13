import { nodeIdOfLocation } from '@/lib/locations/location';
import { machineCheckoutAt } from '@/lib/locations/machineProjectAt';
import { normalizePath } from '@/lib/pathNormalization';
import { createProjectIdFromPath } from '@/lib/projectId';
import { isChatCoveredByPage } from '@/stores/ui/navigationActions';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { ProjectRef } from './worktreeManager';

export const machineProjectInView = (): ProjectRef | null => {
  if (isChatCoveredByPage(useUIStore.getState())) return null;
  const { newSessionDraft: draft, currentSessionId } = useSessionUIStore.getState();
  const directory = draft.open ? draft.directoryOverride : useDirectoryStore.getState().currentDirectory;
  const found = draft.open ? machineCheckoutAt(directory) : machineCheckoutAt(directory, currentSessionId);
  if (found) return { id: found.project.id, path: found.checkout };
  const root = normalizePath(directory);
  return root && nodeIdOfLocation(root) !== null ? { id: createProjectIdFromPath(root), path: root } : null;
};
