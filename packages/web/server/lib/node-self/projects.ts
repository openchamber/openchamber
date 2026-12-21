import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import type { RepositoryRemote } from '../projects/repository-identity.js';

export interface NodeProject {
  projectId?: string;
  directory: string;
  name: string;
  icon?: string;
  color?: string;
  identity: string | null;
  identityUnread: boolean;
  prefix?: string;
  defaultBranch: string | null;
  worktreesUnread?: boolean;
  worktrees: { directory: string; branch: string | null; title?: string; pinnedAt?: number; pinList?: string }[];
}

export interface NodeProjectsDependencies {
  readProjects: () => Promise<{ id?: string; path: string; label: string | null; icon?: string; color?: string }[]>;
  readRemotes: (directory: string) => Promise<RepositoryRemote[]>;
  readPrefix: (directory: string) => Promise<string | undefined>;
  readDefaultBranch: (directory: string) => Promise<string | null>;
  readWorktrees: (directory: string) => Promise<{ path: string; branch: string; title?: string; pinnedAt?: number; pinList?: string }[]>;
}

const toForwardSlashes = (value: string) => value.replace(/\\/g, '/');

const baseName = (directory: string) => toForwardSlashes(directory).replace(/\/+$/, '').split('/').pop() || directory;

export function createNodeProjectsReader(dependencies: NodeProjectsDependencies) {
  const readOne = async ({ id, path, label, icon, color }: Awaited<ReturnType<NodeProjectsDependencies['readProjects']>>[number]): Promise<NodeProject> => {
    const [remotes, prefix, defaultBranch, worktrees] = await Promise.all([
      dependencies.readRemotes(path).catch(() => null),
      dependencies.readPrefix(path).catch(() => undefined),
      dependencies.readDefaultBranch(path).catch(() => null),
      dependencies.readWorktrees(path).catch(() => null),
    ]);
    const root = toForwardSlashes(path);
    return {
      directory: root,
      ...(id && { projectId: id }),
      name: label || baseName(path),
      ...(icon && { icon }),
      ...(color && { color }),
      identity: remotes && repositoryIdentityOfRemotes(remotes),
      identityUnread: !remotes,
      ...(prefix !== undefined && { prefix }),
      defaultBranch,
      ...(worktrees === null && { worktreesUnread: true }),
      worktrees: (worktrees ?? [])
        .map(({ path, branch, ...details }) => ({ directory: toForwardSlashes(path), branch: branch || null, ...details }))
        .filter((worktree) => worktree.directory !== root),
    };
  };

  return async () => Promise.all((await dependencies.readProjects()).map(readOne));
}
