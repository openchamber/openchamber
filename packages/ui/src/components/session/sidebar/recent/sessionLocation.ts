import type { Session } from '@/lib/opencode/model';
import type { WorktreeMetadata } from '@/types/worktree';
import type { DirectoryOwner } from '../sessions/sessionOwnership';
import { formatDirectoryName } from '@/lib/utils';
import { formatProjectLabel, namedBranch, normalizePath } from '../utils';
import { buildWorktreeByPathIndex, checkoutRootOfChild, findPrefixWorktreeEntry, resolveBranchLiveFirst } from '../worktreeIndex';
import type { RowPlace } from '../types';
import { nodeIdOfLocation } from '@/lib/locations/location';

type SidebarSessionLocationProject = {
  id: string;
  label?: string;
  normalizedPath: string;
};

export type SidebarSessionLocation = {
  projectId: string | null;
  groupDirectory: string | null;
  projectLabel: string | null;
  branchLabel: string | null;
  machineName: string | null;
  place: RowPlace | null;
  worktree: WorktreeMetadata | null;
};

type ResolveArgs = {
  sessions: readonly Session[];
  projects: readonly SidebarSessionLocationProject[];
  ownerBySessionId: ReadonlyMap<string, DirectoryOwner>;
  availableWorktreesByProject: ReadonlyMap<string, WorktreeMetadata[]>;
  gitBranches: ReadonlyMap<string, string | null>;
  homeDirectory: string | null;
  rootBranchByProjectId?: ReadonlyMap<string, string | null>;
  hideBranchMatchingProjectLabel: boolean;
  spaceLabelById?: ReadonlyMap<string, string>;
  machineNameById?: ReadonlyMap<string, string>;
};

export const resolveSidebarSessionLocations = ({
  sessions,
  projects,
  ownerBySessionId,
  availableWorktreesByProject,
  gitBranches,
  homeDirectory,
  rootBranchByProjectId,
  hideBranchMatchingProjectLabel,
  spaceLabelById,
  machineNameById,
}: ResolveArgs): Map<string, SidebarSessionLocation> => {
  const locations = new Map<string, SidebarSessionLocation>();
  const worktreeByPath = buildWorktreeByPathIndex(availableWorktreesByProject, projects);
  for (const session of sessions) {
    const directory = normalizePath(session.directory ?? null);
    if (!directory) continue;
    const indexedOwner = ownerBySessionId.get(session.id) ?? null;
    const indexedOwnerId = indexedOwner?.projectId ?? null;
    let owner: SidebarSessionLocationProject | null = indexedOwnerId
      ? projects.find((project) => project.id === indexedOwnerId) ?? null
      : null;
    if (owner && indexedOwner?.kind === 'space') {
      locations.set(session.id, {
        projectId: owner.id,
        groupDirectory: indexedOwner.scopeDirectory,
        projectLabel: formatProjectLabel(owner.label?.trim() || formatDirectoryName(owner.normalizedPath, homeDirectory) || owner.normalizedPath),
        branchLabel: (indexedOwner.spaceId && spaceLabelById?.get(indexedOwner.spaceId)) || null,
        machineName: null,
        place: 'space',
        worktree: null,
      });
      continue;
    }
    const nodeId = indexedOwner?.nodeId ?? nodeIdOfLocation(directory);
    if (owner && indexedOwner && nodeId) {
      locations.set(session.id, {
        projectId: owner.id,
        groupDirectory: indexedOwner.scopeDirectory,
        projectLabel: formatProjectLabel(owner.label?.trim() || formatDirectoryName(owner.normalizedPath, homeDirectory) || owner.normalizedPath),
        branchLabel: namedBranch(resolveBranchLiveFirst(directory, indexedOwner.scopeDirectory, null, gitBranches)),
        machineName: machineNameById?.get(nodeId) || null,
        place: 'machine',
        worktree: null,
      });
      continue;
    }
    if (!owner) {
      let ownerLength = -1;
      for (const project of projects) {
        const projectPath = normalizePath(project.normalizedPath);
        if (projectPath && (directory === projectPath || directory.startsWith(`${projectPath}/`)) && projectPath.length > ownerLength) {
          owner = project;
          ownerLength = projectPath.length;
        }
      }
    }
    if (!owner) continue;
    const worktreeHit = findPrefixWorktreeEntry(directory, worktreeByPath);
    const worktree = worktreeHit && worktreeHit.project.id === owner.id ? worktreeHit.meta : null;
    const projectLabel = formatProjectLabel(owner.label?.trim() || formatDirectoryName(owner.normalizedPath, homeDirectory) || owner.normalizedPath);
    const checkoutRoot = worktree ? normalizePath(worktree.path) : checkoutRootOfChild(session, directory, owner.normalizedPath);
    const rootBranch = normalizePath(owner.normalizedPath) === (worktree ? directory : checkoutRoot ?? directory)
      ? rootBranchByProjectId?.get(owner.id)?.trim() || null
      : null;
    const branch = resolveBranchLiveFirst(
      directory,
      checkoutRoot,
      worktree?.branch,
      gitBranches,
    ) ?? rootBranch;
    const hidden = !branch
      || branch === 'HEAD'
      || (hideBranchMatchingProjectLabel && branch === projectLabel);
    locations.set(session.id, {
      projectId: owner.id,
      groupDirectory: directory,
      projectLabel,
      branchLabel: hidden ? null : branch,
      machineName: null,
      place: null,
      worktree,
    });
  }
  return locations;
};
