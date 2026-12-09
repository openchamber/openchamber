import React from 'react';

import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { machineProjectOfSession, useNodeMark } from '@/lib/locations/nodes-store';
import { useMachineSessionEvidence } from '@/lib/locations/useMachineSessionEvidence';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { useSpaceProjectDirectory } from '@/lib/spaces/spaces-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const useSessionProjectLabel = (sessionId: string | null, directory: string | null): string | null => {
  const availableWorktreesByProject = useSessionUIStore((state) => state.availableWorktreesByProject);
  const spaceProjectDirectory = useSpaceProjectDirectory(directory);
  const machineMark = useNodeMark(nodeIdOfLocation(directory));
  const machineEvidence = useMachineSessionEvidence(machineMark !== null);
  const sessionProjectId = useGlobalSessionsStore((state) => (machineMark && sessionId ? state.entityById.get(sessionId)?.projectID ?? null : null));
  const machineProject = React.useMemo(() => machineProjectOfSession(
    machineMark,
    { directory, projectID: sessionProjectId },
    machineEvidence,
  ), [directory, machineEvidence, machineMark, sessionProjectId]);
  const anchorProjectDirectory = spaceProjectDirectory ?? machineProject?.hubProjectDirectory ?? null;
  return useProjectsStore(
    React.useCallback((state) => {
      const project = resolveProjectForSessionDirectory(
        state.projects,
        availableWorktreesByProject,
        directory,
        anchorProjectDirectory,
      );
      if (!project) return machineProject ? machineProject.name || machinePathOf(machineProject.directory) : null;
      return project.label?.trim()
        || project.path.split('/').filter(Boolean).pop()
        || project.path;
    }, [anchorProjectDirectory, availableWorktreesByProject, directory, machineProject]),
  );
};
