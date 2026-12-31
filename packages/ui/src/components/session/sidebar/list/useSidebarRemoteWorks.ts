import React from 'react';

import { useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';
import { useMachineSessionEvidence } from '@/lib/locations/useMachineSessionEvidence';
import { normalizePath } from '@/lib/pathNormalization';
import { useSidebarSpaces, useSpacesStore, type SpaceMark } from '@/lib/spaces/spaces-store';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { isSplitByComputer, useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { machineSidebarsOf, machineWorksOf, type MachineSidebar } from './machineProjects';
import { hiddenSidebarMachineIds, hiddenSidebarMachineServerIds, remoteSessionsWithoutHiddenMachines, visibleSidebarMachineNodes } from './sidebarMachineVisibility';
import { useMachinesAllowed, useMergedHubRoots } from './useMachineProjects';

const NO_MACHINES: ReadonlyMap<string, NodeMark> = new Map();
const NO_SIDEBARS: readonly MachineSidebar[] = [];

type SidebarProject = { path: string };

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
  const allowed = useMachinesAllowed();
  const showOtherMachines = useSessionDisplayStore((state) => !isVSCode && state.showOtherMachines);
  const nodes = useNodesStore((state) => (isVSCode || !allowed ? NO_MACHINES : state.nodes));
  const hiddenMachineIds = React.useMemo(() => hiddenSidebarMachineIds(nodes), [nodes]);
  const hiddenServerIds = React.useMemo(() => hiddenSidebarMachineServerIds(nodes, hiddenMachineIds), [nodes, hiddenMachineIds]);
  const machineNodes = React.useMemo(() => visibleSidebarMachineNodes(nodes, showOtherMachines, hiddenMachineIds), [nodes, showOtherMachines, hiddenMachineIds]);
  const hubProjectRoots = useMergedHubRoots(projects);
  const split = useSessionDisplayStore(isSplitByComputer);
  const machineSidebars = React.useMemo(() => (split && machineNodes.size > 0 ? machineSidebarsOf(machineNodes) : NO_SIDEBARS), [machineNodes, split]);
  const machineWorks = React.useMemo(() => machineWorksOf(nodes, hubProjectRoots, showOtherMachines, hiddenMachineIds), [hubProjectRoots, nodes, showOtherMachines, hiddenMachineIds]);
  const machineNames = React.useMemo(() => new Map(Array.from(machineNodes.values(), (node) => [node.id, node.name])), [machineNodes]);
  const machineEvidence = useMachineSessionEvidence(machineNodes.size > 0);
  const storedRemoteSessions = useSessionFoldersStore((state) => showOtherMachines ? state.remoteSessions : undefined);
  const remoteSessions = React.useMemo(() => remoteSessionsWithoutHiddenMachines(storedRemoteSessions, hiddenServerIds), [storedRemoteSessions, hiddenServerIds]);
  return { spaceList, spaceLabelById, liveSpaceIds, spacesByProject, machineWorks, machineNames, machineNodes, machineEvidence, machineSidebars, hiddenMachineIds, hiddenServerIds, remoteSessions };
};
