import { useMemo } from 'react';
import { matchSidebarHubProject } from '@/components/session/sidebar/list/machineProjects';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { machineProjectOfSession, useNodeMark } from '@/lib/locations/nodes-store';
import { useMachineSessionEvidence } from '@/lib/locations/useMachineSessionEvidence';
import { normalizePath } from '@/lib/pathNormalization';
import { useProjectsStore } from '@/stores/useProjectsStore';

export function useMachineHubProject(directory: string | null, projectID?: string | null) {
  const projects = useProjectsStore((state) => state.projects);
  const machine = useNodeMark(nodeIdOfLocation(directory));
  const sessions = useMachineSessionEvidence(Boolean(machine));
  return useMemo(() => {
    const checkout = machineProjectOfSession(machine, { directory, projectID }, sessions);
    return checkout && matchSidebarHubProject(checkout, new Set(projects.flatMap((project) => normalizePath(project.path) ?? [])));
  }, [directory, machine, projectID, projects, sessions]);
}
