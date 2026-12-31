import { nodeMarkOf, type NodeMark } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { createProjectIdFromPath } from '@/lib/projectId';
import { DEFAULT_SIDEBAR_SECTIONS, type SidebarSectionEntry } from '@/lib/sidebarSections';
import { formatDirectoryName } from '@/lib/utils';
import type { SidebarNodeWork } from '../sessions/sessionOwnership';
import type { SessionGroupFolderScope, SidebarMachineWork } from '../types';
import type { WorktreeMetadata } from '@/types/worktree';
import { NO_HIDDEN_MACHINE_IDS } from './sidebarMachineVisibility';

export type MachineProjectEntry = {
  machineIcon?: NodeMark['icon'];
  id: string;
  path: string;
  label: string;
  online: boolean;
  icon?: string;
  color?: string;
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

const machineProjectLabel = (project: NodeMark['projects'][number]): string => project.name || formatDirectoryName(project.path, null) || project.path;

export const machineProjectLabelAt = (nodes: ReadonlyMap<string, NodeMark>, projectDirectory: string | null): string | null => {
  const key = normalizePath(projectDirectory);
  const project = key ? nodeMarkOf(nodes, key)?.projects.find((entry) => normalizePath(entry.directory) === key) : undefined;
  return project ? machineProjectLabel(project) : null;
};

export const hasUnmatchedMachineProjects = (nodes: ReadonlyMap<string, NodeMark>, hubRoots: ReadonlySet<string>, atLeast: number, hiddenMachineIds: ReadonlySet<string> = NO_HIDDEN_MACHINE_IDS): boolean => {
  let count = 0;
  for (const node of nodes.values()) {
    if (hiddenMachineIds.has(node.id)) continue;
    for (const project of node.projects) {
      if (!normalizePath(project.directory) || matchSidebarHubProject(project, hubRoots)) continue;
      count += 1;
      if (count >= atLeast) return true;
    }
  }
  return false;
};

export const unmatchedMachineProjects = (nodes: ReadonlyMap<string, NodeMark>, hubRoots: ReadonlySet<string>, hiddenMachineIds: ReadonlySet<string> = NO_HIDDEN_MACHINE_IDS): MachineProjectEntry[] => (
  sortedNodes(nodes).flatMap((node) => hiddenMachineIds.has(node.id) ? [] : node.projects.flatMap((project) => {
    const key = normalizePath(project.directory);
    if (!key || matchSidebarHubProject(project, hubRoots)) return [];
    return [{
      id: createProjectIdFromPath(key),
      path: key,
      label: machineProjectLabel(project),
      online: node.reach === 'online',
      machineIcon: node.icon,
      icon: project.icon,
      color: project.color,
    }];
  }))
);

export const machineCheckoutScopesOf = (nodes: ReadonlyMap<string, NodeMark>, projectPaths: readonly string[], projectRoot: string, hiddenMachineIds: ReadonlySet<string> = NO_HIDDEN_MACHINE_IDS): string[] => {
  const hubRoots = new Set(projectPaths.flatMap((path) => normalizePath(path) ?? []));
  return sortedNodes(nodes).flatMap((node) => hiddenMachineIds.has(node.id) ? [] : node.projects.flatMap((project) => {
    const key = normalizePath(project.directory);
    return key && matchSidebarHubProject(project, hubRoots) === projectRoot ? [key] : [];
  }));
};

export type MachineSidebar = {
  nodeId: string;
  name: string;
  hubName: string | undefined;
  projectIds: ReadonlySet<string>;
  sections: readonly SidebarSectionEntry[];
  hiddenSections: readonly string[];
};

export const machineSidebarsOf = (nodes: ReadonlyMap<string, NodeMark>): MachineSidebar[] => (
  sortedNodes(nodes).flatMap((node) => {
    const idHere = new Map<string, string>();
    for (const project of node.projects) {
      const key = normalizePath(project.directory);
      if (key) idHere.set(project.projectId ?? createProjectIdFromPath(project.path), createProjectIdFromPath(key));
    }
    if (idHere.size === 0 && node.chatsRoots.length === 0) return [];
    const sections = node.sidebar?.sections ?? DEFAULT_SIDEBAR_SECTIONS;
    const projectIdsHere = (ids: readonly string[]) => ids.map((id) => idHere.get(id) ?? id);
    return [{
      nodeId: node.id,
      name: node.name,
      hubName: node.hubName,
      projectIds: new Set(idHere.values()),
      sections: sections.map((entry) => (entry.kind === 'builtin' ? entry : {
        ...entry,
        hideWhenEmpty: true,
        filter: {
          ...entry.filter,
          projectIds: projectIdsHere(entry.filter.projectIds),
          ...(entry.filter.exclude && { exclude: { ...entry.filter.exclude, projectIds: projectIdsHere(entry.filter.exclude.projectIds) } }),
        },
      })),
      hiddenSections: node.sidebar?.hiddenSections ?? [],
    }];
  })
);

type MachineWorks = {
  worksByProject: Map<string, SidebarMachineWork[]>;
  hiddenFolderScopes: Map<string, SessionGroupFolderScope[]>;
  ownership: SidebarNodeWork[];
  worktrees: Map<string, WorktreeMetadata>;
};

export const machineWorksOf = (nodes: ReadonlyMap<string, NodeMark>, hubRoots: ReadonlySet<string>, showOtherMachines = true, hiddenMachineIds: ReadonlySet<string> = NO_HIDDEN_MACHINE_IDS): MachineWorks => {
  const worksByProject = new Map<string, SidebarMachineWork[]>();
  const hiddenFolderScopes = new Map<string, SessionGroupFolderScope[]>();
  const ownership: SidebarNodeWork[] = [];
  const worktrees = new Map<string, WorktreeMetadata>();
  for (const node of sortedNodes(nodes)) {
    const shown = showOtherMachines && !hiddenMachineIds.has(node.id);
    for (const project of node.projects) {
      const key = normalizePath(project.directory);
      if (!key) continue;
      const hubRoot = matchSidebarHubProject(project, hubRoots);
      if (!shown) {
        if (hubRoot) {
          const scopes = hiddenFolderScopes.get(hubRoot) ?? [];
          scopes.push({ scopeKey: key, directory: key });
          hiddenFolderScopes.set(hubRoot, scopes);
        }
        continue;
      }
      for (const item of project.worktreeDetails ?? []) {
        const path = normalizePath(item.directory);
        if (path) worktrees.set(path, { path, projectDirectory: key, label: formatDirectoryName(path, null) || path, branch: item.branch ?? '', title: item.title, pinnedAt: item.pinnedAt, pinList: item.pinList });
      }
      ownership.push({ nodeId: node.id, directory: key, projectDirectory: hubRoot ?? key, worktrees: project.worktrees, chosenWorktrees: project.chosenWorktrees });
      if (!hubRoot) continue;
      const works = worksByProject.get(hubRoot) ?? [];
      works.push({ nodeId: node.id, name: node.name, directory: key });
      worksByProject.set(hubRoot, works);
    }
  }
  return { worksByProject, hiddenFolderScopes, ownership, worktrees };
};
