import type { WorktreeMetadata } from '@/types/worktree';

type WorktreeDiscoveryRun = {
  forceAll: boolean;
  forces: (projectPath: string) => boolean;
};

type WorktreeDiscoveryForce = {
  request: (force: boolean) => void;
  begin: () => WorktreeDiscoveryRun;
  settle: (failedProjectPaths: Iterable<string>) => void;
  cancel: () => void;
};

export const createWorktreeDiscoveryForce = (): WorktreeDiscoveryForce => {
  let pending = false;
  let retry = new Set<string>();
  let active: { forceAll: boolean; retry: ReadonlySet<string> } | null = null;
  return {
    request: (force) => {
      pending = pending || force;
    },
    begin: () => {
      const run = { forceAll: pending, retry };
      active = run;
      pending = false;
      retry = new Set();
      return {
        forceAll: run.forceAll,
        forces: (projectPath) => run.forceAll || run.retry.has(projectPath),
      };
    },
    settle: (failedProjectPaths) => {
      for (const projectPath of failedProjectPaths) retry.add(projectPath);
      active = null;
    },
    cancel: () => {
      if (active) {
        pending = pending || active.forceAll;
        for (const projectPath of active.retry) retry.add(projectPath);
      }
      active = null;
    },
  };
};

type ProjectWorktreeReadArgs = {
  projects: ReadonlyArray<{ id: string; path: string }>;
  run: WorktreeDiscoveryRun;
  worktreesByProject: Map<string, WorktreeMetadata[]>;
  normalizePath: (path: string) => string | null;
  isStale: () => boolean;
  isGitRepository: (projectPath: string) => Promise<boolean>;
  listWorktrees: (project: { id: string; path: string }, options: { force: boolean }) => Promise<WorktreeMetadata[]>;
  runTask: (task: () => Promise<void>) => Promise<void | undefined>;
};

export const readProjectWorktrees = async ({
  projects,
  run,
  worktreesByProject,
  normalizePath,
  isStale,
  isGitRepository,
  listWorktrees,
  runTask,
}: ProjectWorktreeReadArgs): Promise<Set<string>> => {
  const unresolvedProjectPaths = new Set<string>();
  await Promise.all(projects.map((project) => {
    const projectPath = normalizePath(project.path);
    if (!projectPath) return undefined;
    return runTask(async () => {
      if (isStale()) return;
      try {
        const isGitRepo = await isGitRepository(projectPath);
        if (isStale()) return;
        if (!isGitRepo) {
          worktreesByProject.delete(projectPath);
          return;
        }
        const worktrees = await listWorktrees({ id: project.id, path: projectPath }, { force: run.forces(projectPath) });
        if (isStale()) return;
        if (worktrees.length === 0) {
          worktreesByProject.delete(projectPath);
        } else {
          worktreesByProject.set(projectPath, worktrees);
        }
      } catch {
        unresolvedProjectPaths.add(projectPath);
      }
    });
  }));
  return unresolvedProjectPaths;
};
