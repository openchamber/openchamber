import type { NodeMark } from '@/lib/locations/nodes-store';
import { createMachineWorktreeIndex } from '@/lib/locations/machineProjectResolver';
import { normalizePath } from '@/lib/pathNormalization';
import { createProjectIdFromPath } from '@/lib/projectId';
import { formatDirectoryName } from '@/lib/utils';
import type { SidebarNodeWork } from '../sessions/sessionOwnership';
import type { SidebarMachineWork } from '../types';
import type { WorktreeMetadata } from '@/types/worktree';

type MachineProjectEntry = {
  id: string;
  path: string;
  label: string;
};

export const matchSidebarHubProject = (project: NodeMark['projects'][number], hubRoots: ReadonlySet<string>): string | null => {
  for (const directory of [project.hubProjectDirectory, ...project.hubProjectDirectories]) {
    const root = normalizePath(directory);
    if (root && hubRoots.has(root)) return root;
  }
  return null;
};

const sortedNodes = (nodes: ReadonlyMap<string, NodeMark>): NodeMark[] => (
  Array.from(nodes.values()).sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
);

export const unmatchedMachineProjects = (nodes: ReadonlyMap<string, NodeMark>, hubRoots: ReadonlySet<string>): MachineProjectEntry[] => (
  sortedNodes(nodes).flatMap((node) => node.projects.flatMap((project) => {
    const key = normalizePath(project.directory);
    if (!key || matchSidebarHubProject(project, hubRoots)) return [];
    return [{
      id: createProjectIdFromPath(key),
      path: key,
      label: project.name || formatDirectoryName(project.path, null) || project.path,
    }];
  }))
);

export const machineCheckoutScopesOf = (nodes: ReadonlyMap<string, NodeMark>, projectPaths: readonly string[], projectRoot: string): string[] => {
  const hubRoots = new Set(projectPaths.flatMap((path) => normalizePath(path) ?? []));
  return sortedNodes(nodes).flatMap((node) => node.projects.flatMap((project) => {
    const key = normalizePath(project.directory);
    return key && matchSidebarHubProject(project, hubRoots) === projectRoot ? [key] : [];
  }));
};

type MachineWorks = {
  worksByProject: Map<string, SidebarMachineWork[]>;
  ownership: SidebarNodeWork[];
  worktrees: Map<string, WorktreeMetadata>;
  listedWorktrees: Map<string, WorktreeMetadata>;
};

export const machineWorksOf = (nodes: ReadonlyMap<string, NodeMark>, hubRoots: ReadonlySet<string>): MachineWorks => {
  const worksByProject = new Map<string, SidebarMachineWork[]>();
  const ownership: SidebarNodeWork[] = [];
  const worktrees = new Map<string, WorktreeMetadata>();
  const listedWorktrees = new Map<string, WorktreeMetadata>();
  for (const node of sortedNodes(nodes)) {
    for (const project of node.projects) {
      const key = normalizePath(project.directory);
      if (!key) continue;
      for (const item of project.worktreeDetails ?? []) {
        const path = normalizePath(item.directory);
        if (path) worktrees.set(path, { path, projectDirectory: key, label: formatDirectoryName(path, null) || path, branch: item.branch ?? '', title: item.title, pinnedAt: item.pinnedAt, pinList: item.pinList });
      }
      const hubRoot = matchSidebarHubProject(project, hubRoots);
      ownership.push({ nodeId: node.id, directory: key, projectDirectory: hubRoot ?? key, worktrees: project.worktrees, chosenWorktrees: project.chosenWorktrees });
      if (!hubRoot) continue;
      const works = worksByProject.get(hubRoot) ?? [];
      works.push({ nodeId: node.id, name: node.name, directory: key });
      worksByProject.set(hubRoot, works);
    }
  }
  const checkouts = createMachineWorktreeIndex(ownership);
  for (const { worktrees: listed = [], chosenWorktrees = [] } of ownership) {
    for (const path of [...listed, ...chosenWorktrees]) {
      const checkout = worktrees.has(path) ? null : checkouts.checkoutOf(path);
      if (checkout) listedWorktrees.set(path, { path, projectDirectory: checkout, label: formatDirectoryName(path, null) || path, branch: '' });
    }
  }
  return { worksByProject, ownership, worktrees, listedWorktrees };
};
