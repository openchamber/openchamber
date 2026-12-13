import React from 'react';

import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { machineProjectOfPlace } from '@/lib/locations/useMachineSessionEvidence';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { useSpaceProjectDirectory } from '@/lib/spaces/spaces-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

const NO_WORKTREES: ReturnType<typeof useSessionUIStore.getState>['availableWorktreesByProject'] = new Map();

export const useSessionProjectLabel = (sessionId: string | null, directory: string | null): string | null => {
  const availableWorktreesByProject = useSessionUIStore((state) => (directory ? state.availableWorktreesByProject : NO_WORKTREES));
  const spaceProjectDirectory = useSpaceProjectDirectory(directory);
  const machineMark = useNodeMark(nodeIdOfLocation(directory));
  const machineProject = useGlobalSessionsStore((state) => machineProjectOfPlace(machineMark, sessionId, directory, state));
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
