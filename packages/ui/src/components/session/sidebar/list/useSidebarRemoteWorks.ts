import React from 'react';

import { useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';
import { useMachineSessionEvidence } from '@/lib/locations/useMachineSessionEvidence';
import { normalizePath } from '@/lib/pathNormalization';
import { useSidebarSpaces, useSpacesStore, type SpaceMark } from '@/lib/spaces/spaces-store';
import { machineWorksOf } from './machineProjects';

const NO_MACHINES: ReadonlyMap<string, NodeMark> = new Map();

type SidebarProject = { normalizedPath: string };

export const useSidebarRemoteWorks = (projects: readonly SidebarProject[], isVSCode: boolean) => {
  const spaceList = useSidebarSpaces();
  const spaceLabelById = React.useMemo(() => new Map(spaceList.map((space) => [space.id, space.name])), [spaceList]);
  const spacesJourney = useSpacesStore((state) => state.journey);
  const liveSpaceIds = React.useMemo(() => new Set(
    [...(spacesJourney?.values() ?? [])].flatMap((entry) => (entry.state === 'preparing' || entry.state === 'running' ? [entry.id] : [])),
  ), [spacesJourney]);
  const spacesByProject = React.useMemo(() => {
    const byProject = new Map<string, SpaceMark[]>();
    for (const space of spaceList) {
      const projectRoot = normalizePath(space.projectDirectory);
      if (!projectRoot) continue;
      const list = byProject.get(projectRoot);
      if (list) list.push(space);
      else byProject.set(projectRoot, [space]);
    }
    return byProject;
  }, [spaceList]);
  const machineNodes = useNodesStore((state) => (isVSCode ? NO_MACHINES : state.nodes));
  const hubProjectRoots = React.useMemo(() => new Set(projects.map((project) => project.normalizedPath)), [projects]);
  const machineWorks = React.useMemo(() => machineWorksOf(machineNodes, hubProjectRoots), [hubProjectRoots, machineNodes]);
  const machineNames = React.useMemo(() => new Map(Array.from(machineNodes.values(), (node) => [node.id, node.name])), [machineNodes]);
  const machineEvidence = useMachineSessionEvidence(machineNodes.size > 0);
  return { spaceList, spaceLabelById, liveSpaceIds, spacesByProject, machineWorks, machineNames, machineNodes, machineEvidence };
};
