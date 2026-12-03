import { isGuestCommitSha, type HostRequestErrorCode } from '@openchamber/sdk';

import type { GitAPI, GitLogEntry } from '@/lib/api/types';
import { discoversNestedRepos } from '@/lib/nestedRepositories';
import { openMobileWorkspace } from '@/lib/mobileWorkspaceTabs';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { commitSelectionKey, useCommitSelectionStore } from '@/stores/useCommitSelectionStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGitStore } from '@/stores/useGitStore';
import { useUIStore } from '@/stores/useUIStore';

export type GuestOpenCommitResult =
  | { ok: true }
  | { ok: false; code: HostRequestErrorCode; message: string };

type OpenGuestCommitOptions = {
  sha: string;
  directory: string | null;
  git: Pick<GitAPI, 'getGitLog'> | null;
  currentBranch: (directory: string) => Promise<string | null>;
  nestedRepositories?: (root: string) => Promise<readonly string[]>;
  supported: boolean;
};

export const openGuestCommit = async ({ sha, directory, git, currentBranch, nestedRepositories, supported }: OpenGuestCommitOptions): Promise<GuestOpenCommitResult> => {
  if (!supported) return { ok: false, code: 'UNSUPPORTED', message: 'This OpenChamber surface has no Diff view.' };
  if (!isGuestCommitSha(sha)) return { ok: false, code: 'HOST_REJECTED', message: 'Commit id must be 7 to 64 hex characters.' };
  if (!directory) return { ok: false, code: 'NO_DIRECTORY', message: 'No project is open.' };
  if (!git) return { ok: false, code: 'HOST_UNAVAILABLE', message: 'Git is not available yet.' };
  const runtimeKey = getRuntimeKey();
  if (!git.getGitLog) return { ok: false, code: 'HOST_UNAVAILABLE', message: 'Git log is not available yet.' };
  const getGitLog = git.getGitLog;
  const tried = new Set<string>();
  const lookup = async (repositories: readonly (string | undefined)[]): Promise<{ repository: string; entry: GitLogEntry } | null> => {
    for (const repository of repositories) {
      if (!repository || tried.has(repository)) continue;
      tried.add(repository);
      try {
        const entry = (await getGitLog(repository, { maxCount: 1, to: sha })).all[0];
        if (entry && entry.hash.toLowerCase().startsWith(sha.toLowerCase())) return { repository, entry };
      } catch {
        continue;
      }
    }
    return null;
  };
  const selected = useGitStore.getState().nestedRepoSelection.get(directory);
  let found = await lookup([selected, directory]);
  if (!found && nestedRepositories) found = await lookup(await nestedRepositories(directory).catch(() => []));
  if (!found) return { ok: false, code: 'NOT_FOUND', message: 'That commit is not in this project.' };
  const { repository, entry } = found;
  const branch = await currentBranch(repository);
  if (getRuntimeKey() !== runtimeKey) return { ok: false, code: 'HOST_UNAVAILABLE', message: 'The connection changed.' };
  if (repository !== (selected ?? directory)) useGitStore.getState().selectNestedRepo(directory, repository);
  useCommitSelectionStore.getState().select(commitSelectionKey(repository, branch, useGitStore.getState().runtimeKey), entry);
  if (isMobileSurfaceRuntime()) {
    return openMobileWorkspace({ tab: 'changes', commit: { directory: repository } })
      ? { ok: true }
      : { ok: false, code: 'UNSUPPORTED', message: 'This OpenChamber surface has no Diff view.' };
  }
  useUIStore.getState().openContextPanelTab(directory, { mode: 'diff', diffScope: 'commit' });
  return { ok: true };
};

export const listNestedRepositories = async (root: string): Promise<readonly string[]> => {
  if (!discoversNestedRepos(root, useDirectoryStore.getState().homeDirectory)) return [];
  await useGitStore.getState().ensureNestedRepos(root);
  const repositories = useGitStore.getState().nestedReposByRoot.get(root);
  return Array.isArray(repositories) ? repositories : [];
};

export const readCurrentBranch = async (git: GitAPI, directory: string): Promise<string | null> => {
  await useGitStore.getState().ensureStatus(directory, git).catch(() => undefined);
  return useGitStore.getState().directories.get(directory)?.status?.current ?? null;
};
