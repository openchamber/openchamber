import React from 'react';

import { useI18n } from '@/lib/i18n';
import { useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';
import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { isSessionPinned } from '@/lib/sessionPins';
import { isSessionInWork } from '@/lib/sessionWorkMetadata';
import { useSidebarSpaces, useSpacesStore, type SpaceMark } from '@/lib/spaces/spaces-store';
import { sidebarSectionActivityKey, type SessionSidebarBlock } from '../sessionSidebarRowModel';
import { machineSectionBlockId, machineSectionsOf, machineWorksOf, withMachineSectionsCollapsedByDefault, type SidebarProjectMachine } from './machineProjects';

const NO_MACHINES: ReadonlyMap<string, NodeMark> = new Map();

type SidebarProject = { id: string; normalizedPath: string; machine?: SidebarProjectMachine };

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
  const hubProjectRoots = React.useMemo(() => new Set(projects.flatMap((project) => (project.machine ? [] : [project.normalizedPath]))), [projects]);
  const machineWorks = React.useMemo(() => machineWorksOf(machineNodes, hubProjectRoots), [hubProjectRoots, machineNodes]);
  const machineNames = React.useMemo(() => new Map(Array.from(machineNodes.values(), (node) => [node.id, node.name])), [machineNodes]);
  return { spaceList, spaceLabelById, liveSpaceIds, spacesByProject, machineWorks, machineNames };
};

export const useMachineSections = (
  projects: readonly SidebarProject[],
  sessionsByProject: ReadonlyMap<string, readonly Session[]>,
  pinnedSessionIds: ReadonlySet<string>,
) => {
  const { t } = useI18n();
  const sections = React.useMemo(() => machineSectionsOf(projects, (projectId) => (
    (sessionsByProject.get(projectId) ?? []).some((session) => isSessionInWork(session) || isSessionPinned(pinnedSessionIds, session.directory, session.id))
  )), [pinnedSessionIds, projects, sessionsByProject]);
  return React.useMemo(() => {
    const keys = sections.map((section) => sidebarSectionActivityKey(machineSectionBlockId(section.nodeId)));
    const sectioned = new Set(sections.flatMap((section) => section.projectIds));
    const place = (blocks: readonly SessionSidebarBlock[]): readonly SessionSidebarBlock[] => (sections.length === 0 ? blocks : blocks.flatMap((block): SessionSidebarBlock[] => (block.kind !== 'projects' ? [block] : [
      { kind: 'projects', excludedProjectIds: new Set([...(block.excludedProjectIds ?? []), ...sectioned]) },
      ...sections.map((section): SessionSidebarBlock => ({
        kind: 'project-group',
        id: machineSectionBlockId(section.nodeId),
        name: t('sessions.sidebar.machines.section', { machine: section.name || t('sessions.sidebar.grouping.machineUnnamed') }),
        projectIds: section.projectIds,
        hideWhenEmpty: true,
        preview: false,
      })),
    ])));
    const collapsed = (stored: ReadonlySet<string>): ReadonlySet<string> => withMachineSectionsCollapsedByDefault(stored, keys);
    return { keys, place, collapsed };
  }, [sections, t]);
};
