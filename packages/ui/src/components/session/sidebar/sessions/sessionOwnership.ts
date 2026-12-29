import type { Project as OpenCodeProject, Session } from '@/lib/opencode/model';
import { getNormalizedParentDirectory, normalizePath } from '@/lib/pathNormalization';
import type { SpaceMark } from '@/lib/spaces/spaces-store';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { createMachineProjectResolver, createMachineWorktreeIndex, machineRootsByNode } from '@/lib/locations/machineProjectResolver';
import { listIntegrateCheckouts } from '@/lib/worktrees/integrateCheckouts';
import type { ReadOnlySessionAssociation } from '@/lib/worktrees/readOnlySessionAssociation';

type Project = {
  id: string;
  normalizedPath: string;
};

type Worktree = {
  path: string;
};

type SessionProjectMetadata = {
  id?: string | null;
  worktree?: string | null;
};

export type SessionOwnershipRecord = Session & {
  directory?: string | null;
  projectID?: string | null;
  project?: SessionProjectMetadata | null;
};

type AuthoritativeOpenCodeProject = Pick<OpenCodeProject, 'id' | 'worktree'>;

export type DirectoryOwner = {
  projectId: string;
  projectRoot: string;
  scopeDirectory: string;
  kind: 'project' | 'worktree' | 'space' | 'node';
  spaceId?: string;
  nodeId?: string;
  checkoutDirectory?: string;
};

export type SidebarNodeWork = {
  nodeId: string;
  directory: string;
  projectDirectory: string;
  worktrees?: readonly string[];
  chosenWorktrees?: readonly string[];
};

export type SessionOwnershipIndex = {
  bySessionId: Map<string, DirectoryOwner>;
  sessionsByProject: Map<string, Session[]>;
  archivedSessionsByProject: Map<string, Session[]>;
  sessionsByScope: Map<string, Set<string>>;
  directoryResolutions: number;
};

const shouldReplaceOwner = (existing: DirectoryOwner | undefined, candidate: DirectoryOwner): boolean => {
  if (!existing) return true;
  if (candidate.kind !== existing.kind) {
    return candidate.kind === 'project';
  }
  if (candidate.projectRoot.length !== existing.projectRoot.length) {
    return candidate.projectRoot.length > existing.projectRoot.length;
  }
  return candidate.projectId.localeCompare(existing.projectId) < 0;
};

const setOwner = (owners: Map<string, DirectoryOwner>, directory: string, candidate: DirectoryOwner): void => {
  if (shouldReplaceOwner(owners.get(directory), candidate)) {
    owners.set(directory, candidate);
  }
};

const resolveSessionDirectory = (session: SessionOwnershipRecord): string | null => {
  return normalizePath(session.directory) ?? normalizePath(session.project?.worktree);
};

const getOpenCodeProjectId = (session: SessionOwnershipRecord): string | null => {
  return session.projectID || session.project?.id || null;
};

export const createSessionOwnershipIndex = (
  sessions: SessionOwnershipRecord[],
  projects: Project[],
  availableWorktreesByProject: Map<string, Worktree[]>,
  isVSCode: boolean,
  archivedSessions: SessionOwnershipRecord[] = [],
  authoritativeProjects: readonly AuthoritativeOpenCodeProject[] = [],
  spaces: readonly SpaceMark[] = [],
  nestedSessionOwners?: ReadonlyMap<string, ReadOnlySessionAssociation>,
  nodeWorks: readonly SidebarNodeWork[] = [],
  machineEvidence: readonly SessionOwnershipRecord[] = [...sessions, ...archivedSessions],
  goneDirectories: ReadonlySet<string> = new Set(),
): SessionOwnershipIndex => {
  const ownerByDirectory = new Map<string, DirectoryOwner>();
  const projectByRoot = new Map<string, Project>();

  for (const project of projects) {
    const projectRoot = normalizePath(project.normalizedPath);
    if (!projectRoot) continue;
    const existingProject = projectByRoot.get(projectRoot);
    if (!existingProject || project.id.localeCompare(existingProject.id) < 0) {
      projectByRoot.set(projectRoot, project);
    }
    setOwner(ownerByDirectory, projectRoot, {
      projectId: project.id,
      projectRoot,
      scopeDirectory: projectRoot,
      kind: 'project',
      nodeId: nodeIdOfLocation(projectRoot) ?? undefined,
    });
  }

  if (!isVSCode) {
    for (const [projectPath, worktrees] of availableWorktreesByProject) {
      const projectRoot = normalizePath(projectPath);
      const project = projectRoot ? projectByRoot.get(projectRoot) : undefined;
      if (!project || !projectRoot) continue;
      for (const worktree of worktrees) {
        const directory = normalizePath(worktree.path);
        if (!directory) continue;
        setOwner(ownerByDirectory, directory, {
          projectId: project.id,
          projectRoot,
          scopeDirectory: directory,
          kind: 'worktree',
        });
      }
    }
  }

  if (!isVSCode) {
    for (const checkout of listIntegrateCheckouts()) {
      const project = checkout.projectPaths.flatMap((path) => projectByRoot.get(path) ?? [])[0];
      const projectRoot = project ? normalizePath(project.normalizedPath) : null;
      if (!project || !projectRoot) continue;
      setOwner(ownerByDirectory, checkout.path, {
        projectId: project.id,
        projectRoot,
        scopeDirectory: projectRoot,
        kind: 'project',
      });
    }
    for (const space of spaces) {
      const projectRoot = normalizePath(space.projectDirectory);
      const directory = normalizePath(space.directory);
      const project = projectRoot ? projectByRoot.get(projectRoot) : undefined;
      if (!project || !projectRoot || !directory) continue;
      setOwner(ownerByDirectory, directory, {
        projectId: project.id,
        projectRoot,
        scopeDirectory: directory,
        kind: 'space',
        spaceId: space.id,
      });
    }
    for (const work of nodeWorks) {
      const projectRoot = normalizePath(work.projectDirectory);
      const directory = normalizePath(work.directory);
      const project = projectRoot ? projectByRoot.get(projectRoot) : undefined;
      if (!project || !projectRoot || !directory || directory === projectRoot) continue;
      setOwner(ownerByDirectory, directory, {
        projectId: project.id,
        projectRoot,
        scopeDirectory: directory,
        kind: 'node',
        nodeId: work.nodeId,
      });
    }
  }

  const canonicalOwnerByOpenCodeProjectId = new Map<string, DirectoryOwner | null>();
  const authoritativeProjectIds = new Set<string>();
  const registerCanonicalOwner = (openCodeProjectId: string, worktree: string | null | undefined): void => {
    if (openCodeProjectId === 'global') return;
    const canonicalRoot = normalizePath(worktree ?? null);
    const project = canonicalRoot ? projectByRoot.get(canonicalRoot) : undefined;
    const candidate = project && canonicalRoot ? {
      projectId: project.id,
      projectRoot: canonicalRoot,
      scopeDirectory: canonicalRoot,
      kind: 'project' as const,
    } : null;
    if (!canonicalOwnerByOpenCodeProjectId.has(openCodeProjectId)) {
      canonicalOwnerByOpenCodeProjectId.set(openCodeProjectId, candidate);
      return;
    }
    const existing = canonicalOwnerByOpenCodeProjectId.get(openCodeProjectId);
    if (!existing || !candidate || existing.projectRoot !== candidate.projectRoot) {
      canonicalOwnerByOpenCodeProjectId.set(openCodeProjectId, null);
    }
  };

  for (const project of authoritativeProjects) {
    if (!project.id) continue;
    authoritativeProjectIds.add(project.id);
    registerCanonicalOwner(project.id, project.worktree);
  }
  for (const session of [...sessions, ...archivedSessions]) {
    const openCodeProjectId = session.project?.id;
    if (!openCodeProjectId || authoritativeProjectIds.has(openCodeProjectId)) continue;
    const canonicalRoot = normalizePath(session.project?.worktree ?? null);
    if (!canonicalRoot || !projectByRoot.has(canonicalRoot)) continue;
    registerCanonicalOwner(openCodeProjectId, session.project?.worktree);
  }

  const resolvedOwners = new Map<string, DirectoryOwner | null>();
  const bySessionId = new Map<string, DirectoryOwner>();
  const sessionsByProject = new Map<string, Session[]>();
  const archivedSessionsByProject = new Map<string, Session[]>();
  const sessionsByScope = new Map<string, Set<string>>();

  const resolveOwner = (directory: string | null): DirectoryOwner | null => {
    if (!directory) return null;
    if (resolvedOwners.has(directory)) {
      return resolvedOwners.get(directory) ?? null;
    }

    if (isVSCode) {
      const owner = ownerByDirectory.get(directory) ?? null;
      resolvedOwners.set(directory, owner);
      return owner;
    }

    const visited: string[] = [];
    let current: string | null = directory;
    let owner: DirectoryOwner | null = null;
    while (current) {
      if (resolvedOwners.has(current)) {
        owner = resolvedOwners.get(current) ?? null;
        break;
      }
      visited.push(current);
      owner = ownerByDirectory.get(current) ?? null;
      if (owner) break;
      current = getNormalizedParentDirectory(current);
    }
    for (const visitedDirectory of visited) {
      resolvedOwners.set(visitedDirectory, owner);
    }
    return owner;
  };

  const machineWorktrees = createMachineWorktreeIndex(nodeWorks);
  const machineProjectOf = !isVSCode && nodeWorks.length > 0
    ? createMachineProjectResolver(
      machineRootsByNode(nodeWorks.map((work) => work.directory)),
      machineEvidence.map((session) => ({ directory: resolveSessionDirectory(session), projectID: getOpenCodeProjectId(session) })),
      machineWorktrees,
    )
    : null;
  const resolveNodeWorktreeOwner = (session: SessionOwnershipRecord, sessionDirectory: string | null): DirectoryOwner | null => {
    const nodeId = nodeIdOfLocation(sessionDirectory);
    const root = nodeId && machineProjectOf ? machineProjectOf({ directory: sessionDirectory, projectID: getOpenCodeProjectId(session) }) : null;
    const projectOwner = root ? resolveOwner(root) : null;
    const scopeDirectory = sessionDirectory ? machineWorktrees.rootOf(sessionDirectory) ?? sessionDirectory : null;
    return root && projectOwner && nodeId && scopeDirectory ? { projectId: projectOwner.projectId, projectRoot: projectOwner.projectRoot, scopeDirectory, kind: 'node', nodeId, checkoutDirectory: root } : null;
  };

  const resolveFallbackOwner = (session: SessionOwnershipRecord, sessionDirectory: string | null, canonicalOwner: DirectoryOwner | null): DirectoryOwner | null => {
    if (isVSCode) return null;
    if (nodeIdOfLocation(sessionDirectory)) return resolveNodeWorktreeOwner(session, sessionDirectory) ?? (sessionDirectory && goneDirectories.has(sessionDirectory) ? canonicalOwner : null);
    return canonicalOwner;
  };

  const bucket = (
    input: SessionOwnershipRecord[],
    target: Map<string, Session[]>,
    scopeTarget?: Map<string, Set<string>>,
  ): void => {
    for (const session of input) {
      const sessionDirectory = resolveSessionDirectory(session);
      const exactOwner = resolveOwner(sessionDirectory);
      const exactDirectoryOwner = sessionDirectory ? ownerByDirectory.get(sessionDirectory) : undefined;
      const canonicalOwner = canonicalOwnerByOpenCodeProjectId.get(getOpenCodeProjectId(session) ?? '') ?? null;
      const preferredOwner = exactOwner?.kind === 'project'
        && exactOwner !== exactDirectoryOwner
        && canonicalOwner
        && canonicalOwner.projectRoot.length > exactOwner.projectRoot.length
        ? canonicalOwner
        : exactOwner;
      const association = !exactOwner && !isVSCode && !session.time?.archived && !session.parentID
        ? nestedSessionOwners?.get(session.id)
        : undefined;
      const associationOwner = association
        && sessionDirectory === association.directory
        && projectByRoot.get(association.projectRoot)?.id === association.projectId
        ? ownerByDirectory.get(association.projectRoot)
        : null;
      const nestedWorktreeOwner = preferredOwner?.nodeId && sessionDirectory && machineWorktrees.rootOf(sessionDirectory)
        ? resolveNodeWorktreeOwner(session, sessionDirectory)
        : null;
      const owner = nestedWorktreeOwner ?? preferredOwner ?? associationOwner ?? resolveFallbackOwner(session, sessionDirectory, canonicalOwner);
      if (!owner) continue;
      bySessionId.set(session.id, owner);
      const projectSessions = target.get(owner.projectId);
      if (projectSessions) {
        projectSessions.push(session);
      } else {
        target.set(owner.projectId, [session]);
      }
      if (!scopeTarget) continue;
      const scopeSessions = scopeTarget.get(owner.scopeDirectory);
      if (scopeSessions) {
        scopeSessions.add(session.id);
      } else {
        scopeTarget.set(owner.scopeDirectory, new Set([session.id]));
      }
    }
  };

  bucket(sessions, sessionsByProject, sessionsByScope);
  bucket(archivedSessions.filter((session) => !session.parentID), archivedSessionsByProject);

  return {
    bySessionId,
    sessionsByProject,
    archivedSessionsByProject,
    sessionsByScope,
    directoryResolutions: resolvedOwners.size,
  };
};

export const orderSessionOwnership = (
  ownership: SessionOwnershipIndex,
  orderedSessions: readonly Session[],
  previous: SessionOwnershipIndex | null,
): SessionOwnershipIndex => {
  const sessionsByProject = new Map<string, Session[]>();
  for (const session of orderedSessions) {
    const owner = ownership.bySessionId.get(session.id);
    if (!owner) continue;
    const projectSessions = sessionsByProject.get(owner.projectId);
    if (projectSessions) projectSessions.push(session);
    else sessionsByProject.set(owner.projectId, [session]);
  }
  for (const [projectId, sessions] of sessionsByProject) {
    const before = previous?.sessionsByProject.get(projectId);
    if (before && before.length === sessions.length && before.every((session, index) => session === sessions[index])) sessionsByProject.set(projectId, before);
  }
  return { ...ownership, sessionsByProject };
};
