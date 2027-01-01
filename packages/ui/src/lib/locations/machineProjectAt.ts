import { matchSidebarHubProject } from '@/components/session/sidebar/list/machineProjects';
import type { ProjectEntry } from '@/lib/api/types';
import { normalizePath } from '@/lib/pathNormalization';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { createProjectIdFromPath } from '@/lib/projectId';
import type { WorktreeMetadata } from '@/types/worktree';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { nodeMarkOf, useNodesStore } from './nodes-store';
import { machineProjectOfPlace } from './useMachineSessionEvidence';

type MachineProject = ProjectEntry | { id: string; path: string };

export const resolveProjectAt = (
  projects: ProjectEntry[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  directory: string | null,
  sessionId: string | null = null,
): MachineProject | null => resolveProjectForSessionDirectory(projects, availableWorktreesByProject, directory) ?? machineProjectAt(directory, sessionId);

export const machineCheckoutAt = (directory: string | null, sessionId: string | null = null): { project: MachineProject; checkout: string } | null => {
  const checkout = machineProjectOfPlace(nodeMarkOf(useNodesStore.getState().nodes, directory), sessionId, directory, useGlobalSessionsStore.getState());
  const root = normalizePath(checkout?.directory);
  if (!checkout || !root) return null;
  const byRoot = new Map(useProjectsStore.getState().projects.map((project) => [normalizePath(project.path) ?? '', project]));
  const hubRoot = matchSidebarHubProject(checkout, new Set(byRoot.keys()));
  return { project: (hubRoot && byRoot.get(hubRoot)) || { id: createProjectIdFromPath(root), path: root }, checkout: root };
};

export const machineProjectAt = (directory: string | null, sessionId: string | null = null): MachineProject | null =>
  machineCheckoutAt(directory, sessionId)?.project ?? null;
