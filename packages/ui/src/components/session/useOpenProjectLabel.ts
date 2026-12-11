import { useShallow } from 'zustand/react/shallow';

import { nodeIdOfLocation } from '@/lib/locations/location';
import { isChatCoveredByPage } from '@/stores/ui/navigationActions';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionProjectLabel } from './useSessionProjectLabel';

export const useOpenProjectLabel = (): string | null => {
  const onMachine = useSessionUIStore(useShallow(({ newSessionDraft: draft, currentSessionId, currentSessionDirectory }) => {
    const directory = draft.open ? draft.directoryOverride : currentSessionDirectory;
    return nodeIdOfLocation(directory) ? { directory, sessionId: draft.open ? null : currentSessionId } : null;
  }));
  const coveredByPage = useUIStore((state) => onMachine !== null && isChatCoveredByPage(state));
  const machineProjectLabel = useSessionProjectLabel(onMachine?.sessionId ?? null, coveredByPage ? null : onMachine?.directory ?? null);
  const activeProjectLabel = useProjectsStore((state) => {
    const project = state.projects.find((candidate) => candidate.id === state.activeProjectId);
    return project?.label?.trim() || project?.path.split(/[\\/]/).filter(Boolean).at(-1) || null;
  });
  return machineProjectLabel ?? activeProjectLabel;
};
