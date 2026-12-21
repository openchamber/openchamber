import { z } from 'zod';
import { primaryWorktreeRootFromGitDir } from '../git/repository-root.js';
import { getCheckedOutBranch, resolveRepositoryGitPaths, resolveWorktreeTopLevel } from '../git/service.js';
import { resolveGitHubRepoFromDirectory } from '../github/repo/index.js';
import { resolveGitLabProjectsFromDirectory } from '../gitlab/repo.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';

export type ReadProviderRemote = (directory: string, provider: string, instance: string) => Promise<{ remote: string; sshUrl: string | null } | null>;

export const CLEANUP_GRACE_MS = 3 * 60_000;

interface PullRequestCheckout {
  directory: string;
  branch: string;
  repository: string;
  projects: string[];
  provider: string;
  instance: string;
  readProviderRemote: ReadProviderRemote | undefined;
}

const cleanupSettingsSchema = z.object({
  mergedWorktreeCleanupEnabled: z.boolean().catch(false),
  projects: z.array(z.object({ path: z.string().min(1) })).catch([]),
}).catch({ mergedWorktreeCleanupEnabled: false, projects: [] });

export const cleanupProjectsOf = (settings: SettingsDocument | null) => {
  const { mergedWorktreeCleanupEnabled, projects } = cleanupSettingsSchema.parse(settings);
  return mergedWorktreeCleanupEnabled ? projects.map((project) => project.path) : null;
};

const repositoryBehind = async (directory: string, { remote, sshUrl }: { remote: string; sshUrl: string | null }, provider: string, instance: string) => {
  if (provider === 'github') {
    const { repo } = await resolveGitHubRepoFromDirectory(directory, remote);
    return repo && repo.host.toLowerCase() === instance.toLowerCase() ? `${repo.owner}/${repo.repo}` : null;
  }
  if (provider === 'gitlab') {
    const { projects } = await resolveGitLabProjectsFromDirectory(directory, instance, remote, { exactRemote: true, sshUrl });
    return projects[0]?.projectPath ?? null;
  }
  return null;
};

const comparablePath = (directory: string) => directory.replace(/\\/g, '/').replace(/\/+$/, '');
const holds = (checkout: string, directory: string) => directory === checkout || directory.startsWith(`${checkout}/`);

const commonDirectoryOf = async (directory: string) => {
  const gitPaths = await resolveRepositoryGitPaths(directory).catch(() => null);
  return gitPaths?.supported ? comparablePath(gitPaths.commonDirectory) : null;
};

export async function isPullRequestWorktree({ directory, branch, repository, projects, provider, instance, readProviderRemote }: PullRequestCheckout) {
  if (!readProviderRemote || await getCheckedOutBranch(directory) !== branch) return false;
  const gitPaths = await resolveRepositoryGitPaths(directory);
  if (!gitPaths.supported || gitPaths.gitDirectory === gitPaths.commonDirectory) return false;
  const commonDirectory = comparablePath(gitPaths.commonDirectory);
  const mainCheckout = primaryWorktreeRootFromGitDir(commonDirectory);
  if (!mainCheckout) return false;
  const projectPaths = projects.map(comparablePath);
  const worktree = comparablePath((await resolveWorktreeTopLevel(directory)).root);
  if (projectPaths.some((project) => holds(worktree, project))) return false;
  const inRepository = projectPaths.filter((project) => holds(mainCheckout, project));
  const owned = await Promise.all(inRepository.map(async (project) => await commonDirectoryOf(project) === commonDirectory));
  if (!owned.includes(true)) return false;
  const remote = await readProviderRemote(directory, provider, instance);
  if (!remote) return false;
  const behind = await repositoryBehind(directory, remote, provider, instance);
  return behind !== null && behind.toLowerCase() === repository.toLowerCase();
}

export async function cleanupMayArchive({ readSettings, head, ...checkout }: Pick<PullRequestCheckout, 'directory' | 'provider' | 'instance' | 'readProviderRemote'> & {
  readSettings: () => Promise<SettingsDocument | null>;
  head: { branch: string; repository: string } | undefined;
}) {
  if (!head) return false;
  const projects = cleanupProjectsOf(await readSettings().catch(() => null));
  if (!projects) return false;
  return isPullRequestWorktree({ ...checkout, ...head, projects }).catch(() => false);
}
