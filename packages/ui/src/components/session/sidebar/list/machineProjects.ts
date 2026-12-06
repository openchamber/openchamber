import type { NodeMark } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { createProjectIdFromPath } from '@/lib/projectId';
import { formatDirectoryName } from '@/lib/utils';
import type { SessionSidebarBlock } from '../sessionSidebarBlocks';
import type { SidebarNodeWork } from '../sessions/sessionOwnership';
import type { SidebarMachineWork } from '../types';

export type SidebarProjectMachine = { nodeId: string; name: string };

type MachineProjectEntry = {
  id: string;
  path: string;
  label: string;
  normalizedPath: string;
  machine: SidebarProjectMachine;
};

export type MachineSection = { nodeId: string; name: string; projectIds: string[] };

const hubRootOf = (hubProjectDirectory: string | null, hubRoots: ReadonlySet<string>): string | null => {
  const root = normalizePath(hubProjectDirectory);
  return root && hubRoots.has(root) ? root : null;
};

const sortedNodes = (nodes: ReadonlyMap<string, NodeMark>): NodeMark[] => (
  Array.from(nodes.values()).sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
);

export const unmatchedMachineProjects = (nodes: ReadonlyMap<string, NodeMark>, hubRoots: ReadonlySet<string>): MachineProjectEntry[] => (
  sortedNodes(nodes).flatMap((node) => node.projects.flatMap((project) => {
    const key = normalizePath(project.directory);
    if (!key || hubRootOf(project.hubProjectDirectory, hubRoots)) return [];
    return [{
      id: createProjectIdFromPath(key),
      path: key,
      label: project.name || formatDirectoryName(project.path, null) || project.path,
      normalizedPath: key,
      machine: { nodeId: node.id, name: node.name },
    }];
  }))
);

type MachineWorks = {
  worksByProject: Map<string, SidebarMachineWork[]>;
  ownership: SidebarNodeWork[];
};

export const machineWorksOf = (nodes: ReadonlyMap<string, NodeMark>, hubRoots: ReadonlySet<string>): MachineWorks => {
  const worksByProject = new Map<string, SidebarMachineWork[]>();
  const ownership: SidebarNodeWork[] = [];
  for (const node of sortedNodes(nodes)) {
    for (const project of node.projects) {
      const key = normalizePath(project.directory);
      if (!key) continue;
      const hubRoot = hubRootOf(project.hubProjectDirectory, hubRoots);
      ownership.push({ nodeId: node.id, directory: key, projectDirectory: hubRoot ?? key, worktrees: project.worktrees, chosenWorktrees: project.chosenWorktrees });
      if (!hubRoot) continue;
      const works = worksByProject.get(hubRoot) ?? [];
      works.push({ nodeId: node.id, name: node.name, directory: key, worktree: false });
      worksByProject.set(hubRoot, works);
    }
  }
  return { worksByProject, ownership };
};

export const machineSectionsOf = (projects: readonly { id: string; machine?: SidebarProjectMachine }[], movedOut: (projectId: string) => boolean): MachineSection[] => {
  const sections = new Map<string, MachineSection>();
  for (const project of projects) {
    if (!project.machine) continue;
    const section = sections.get(project.machine.nodeId) ?? { nodeId: project.machine.nodeId, name: project.machine.name, projectIds: [] };
    if (!movedOut(project.id)) section.projectIds.push(project.id);
    sections.set(project.machine.nodeId, section);
  }
  return Array.from(sections.values()).filter((section) => section.projectIds.length > 0);
};

export const machineSectionBlockId = (nodeId: string): string => `node:${nodeId}`;

export const placeMachineSections = (
  blocks: readonly SessionSidebarBlock[],
  sections: readonly MachineSection[],
  nameOf: (section: MachineSection) => string,
): readonly SessionSidebarBlock[] => {
  if (sections.length === 0) return blocks;
  const sectioned = sections.flatMap((section) => section.projectIds);
  const groups = sections.map((section) => ({
    kind: 'project-group' as const,
    id: machineSectionBlockId(section.nodeId),
    name: nameOf(section),
    projectIds: section.projectIds,
    hideWhenEmpty: true,
    preview: false,
  }));
  return blocks.map((block): SessionSidebarBlock => (block.kind !== 'projects' ? block : {
    kind: 'projects',
    excludedProjectIds: new Set([...(block.excludedProjectIds ?? []), ...sectioned]),
    groups: [...(block.groups ?? []), ...groups],
  }));
};

export const withMachineSectionsCollapsedByDefault = (stored: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> => {
  if (keys.length === 0) return stored;
  const next = new Set(stored);
  for (const key of keys) {
    if (stored.has(key)) next.delete(key);
    else next.add(key);
  }
  return next;
};
