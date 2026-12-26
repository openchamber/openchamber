import type { CheckoutGitContext } from '../git/service-contracts.js';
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
  readCheckout: (directory: string) => Promise<CheckoutGitContext | null | undefined>;
  readRemotes: (directory: string, checkout?: CheckoutGitContext) => Promise<RepositoryRemote[]>;
  readPrefix: (directory: string, checkout?: CheckoutGitContext) => Promise<string | undefined>;
  readDefaultBranch: (directory: string) => Promise<string | null>;
  readWorktrees: (directory: string, checkout?: CheckoutGitContext) => Promise<{ path: string; branch: string; title?: string; pinnedAt?: number; pinList?: string }[]>;
}

const toForwardSlashes = (value: string) => value.replace(/\\/g, '/');

const baseName = (directory: string) => toForwardSlashes(directory).replace(/\/+$/, '').split('/').pop() || directory;

export function createNodeProjectsReader(dependencies: NodeProjectsDependencies) {
  const readOne = async ({ id, path, label, icon, color }: Awaited<ReturnType<NodeProjectsDependencies['readProjects']>>[number]): Promise<NodeProject> => {
    const checkout = await dependencies.readCheckout(path).catch(() => undefined);
    const [remotes, prefix, defaultBranch, worktrees] = checkout === null ? [null, undefined, null, []] : await Promise.all([
      dependencies.readRemotes(path, checkout).catch(() => null),
      dependencies.readPrefix(path, checkout).catch(() => undefined),
      dependencies.readDefaultBranch(path).catch(() => null),
      dependencies.readWorktrees(path, checkout).catch(() => null),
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
