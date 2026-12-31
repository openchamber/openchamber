import React from 'react';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useMachineHubProject } from '@/components/layout/useMachineHubProject';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSpaceProjectDirectory } from '@/lib/spaces/spaces-store';

type ProjectEntry = Parameters<typeof resolveProjectForSessionDirectory>[0][number];
type WorktreesByProject = Parameters<typeof resolveProjectForSessionDirectory>[1];

export function useSelectionProjectRef(
  projects: ProjectEntry[],
  availableWorktreesByProject: WorktreesByProject,
  selectionDirectory: string,
  sessionId: string | null | undefined,
) {
  const node = nodeIdOfLocation(selectionDirectory);
  const remoteProjectID = useGlobalSessionsStore((state) => (
    node && sessionId ? state.entityById.get(sessionId)?.projectID : null
  ));
  const hubRoot = useMachineHubProject(selectionDirectory, remoteProjectID);
  const spaceProjectDirectory = useSpaceProjectDirectory(selectionDirectory);
  const currentProjectRef = React.useMemo(() => {
    const targetDirectory = node ? hubRoot : selectionDirectory;
    if (!targetDirectory) return null;
    const resolved = resolveProjectForSessionDirectory(
      projects,
      availableWorktreesByProject,
      targetDirectory,
      spaceProjectDirectory,
    );
    return resolved ? { id: resolved.id, path: resolved.path } : null;
  }, [availableWorktreesByProject, hubRoot, node, projects, selectionDirectory, spaceProjectDirectory]);

  return { currentProjectRef, isRemoteSession: Boolean(node) };
}
