import { z } from 'zod';
import { primaryWorktreeRootFromGitDir } from '../git/repository-root.js';
import { getCheckedOutBranch, resolveRepositoryGitPaths, resolveWorktreeTopLevel } from '../git/service.js';
import { resolveGitHubRepoFromDirectory } from '../github/repo/index.js';
import { resolveGitLabProjectsFromDirectory } from '../gitlab/repo.js';
import type * as API from '../../../contracts/lib/pr-watch/worktree.js';
export type { ReadProviderRemote } from '../../../contracts/lib/pr-watch/worktree.js';

export const CLEANUP_GRACE_MS = 180_000;
const cleanup = z.object({
  mergedWorktreeCleanupEnabled: z.boolean().catch(false),
  projects: z.array(z.object({ path: z.string().min(1) })).catch([]),
});
export const cleanupProjectsOf: typeof API.cleanupProjectsOf = settings => {
  const parsed = cleanup.safeParse(settings);
  return parsed.data?.mergedWorktreeCleanupEnabled ? parsed.data.projects.map(project => project.path) : null;
};
const normalize = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '');
const under = (folder: string) => (path: string) => path === folder || path.startsWith(`${folder}/`);
export const isPullRequestWorktree: typeof API.isPullRequestWorktree = async ({
  branch, directory, projects, readProviderRemote, provider, instance, repository,
}) => {
  if (!readProviderRemote || await getCheckedOutBranch(directory) !== branch) return false;
  const paths = await resolveRepositoryGitPaths(directory);
  if (!paths.supported || paths.gitDirectory === paths.commonDirectory) return false;
  const common = normalize(paths.commonDirectory);
  const primary = primaryWorktreeRootFromGitDir(common);
  if (!primary) return false;
  const registered = projects.map(normalize);
  const checkout = await resolveWorktreeTopLevel(directory);
  if (registered.some(under(normalize(checkout.root)))) return false;
  const owners = await Promise.all(registered.filter(under(primary)).map(async path => {
    const root = await resolveRepositoryGitPaths(path).catch(() => null);
    return root?.supported && normalize(root.commonDirectory) === common;
  }));
  if (!owners.includes(true)) return false;
  const remote = await readProviderRemote(directory, provider, instance);
  if (!remote) return false;
  if (provider === 'github') {
    const { repo } = await resolveGitHubRepoFromDirectory(directory, remote.remote);
    return !!repo && repo.host.toLowerCase() === instance.toLowerCase()
      && `${repo.owner}/${repo.repo}`.toLowerCase() === repository.toLowerCase();
  }
  if (provider !== 'gitlab') return false;
  const resolved = await resolveGitLabProjectsFromDirectory(directory, instance, remote.remote, { exactRemote: true, sshUrl: remote.sshUrl });
  return resolved.projects[0]?.projectPath?.toLowerCase() === repository.toLowerCase();
};
export const cleanupMayArchive: typeof API.cleanupMayArchive = async ({ head, readSettings, ...options }) => {
  if (!head) return false;
  const projects = cleanupProjectsOf(await readSettings().catch(() => null));
  return projects !== null && isPullRequestWorktree({ ...options, ...head, projects }).catch(() => false);
};
