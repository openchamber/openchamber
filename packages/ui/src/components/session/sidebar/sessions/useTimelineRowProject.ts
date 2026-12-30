import React from 'react';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { projectPathFromId } from '@/lib/projectId';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { machineProjectLabelAt } from '../list/machineProjects';
import type { SecondaryMeta } from './sessionNodeItemProps';
import type { TimelineRowProject } from './SessionTimelineRowBody';

export function useTimelineRowProject(shown: boolean, projectId: string | null, secondaryMeta?: SecondaryMeta | null): TimelineRowProject | null {
  const registeredProject = useProjectsStore(
    React.useCallback((state) => (shown && projectId ? state.projects.find((entry) => entry.id === projectId) ?? null : null), [shown, projectId]),
  );
  const rowLabel = secondaryMeta?.place === 'machine' ? secondaryMeta.projectLabel : null;
  const unregisteredId = shown && !registeredProject ? projectId : null;
  const machineDirectory = React.useMemo(() => (unregisteredId && !rowLabel ? projectPathFromId(unregisteredId) : null), [unregisteredId, rowLabel]);
  const listedLabel = useNodesStore((state) => machineProjectLabelAt(state.nodes, machineDirectory));
  const machineProjectLabel = rowLabel || listedLabel;
  return React.useMemo(
    () => registeredProject ?? (unregisteredId && machineProjectLabel ? { id: unregisteredId, label: machineProjectLabel } : null),
    [registeredProject, unregisteredId, machineProjectLabel],
  );
}
