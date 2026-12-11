
import { toast } from '@/components/ui';
import { resolveGitRepositoryPrefix, validateWorktreeDirectory } from '@/lib/gitApi';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import type { ProjectRef } from '@/lib/openchamberConfig';
import { normalizePath } from '@/lib/pathNormalization';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { waitForWorktreeGitReady } from '@/lib/worktrees/worktreeBootstrap';
import type { WorktreeMetadata } from '@/types/worktree';

type StartDirectoryFallback = 'unknown' | 'missing' | 'unverified';

type WorktreeStartDirectory =
  | { directory: string; fallback: null }
  | { directory: string; fallback: StartDirectoryFallback; folder: string | null };

export type WorktreeStartDirectoryDeps = {
  readProjectFolder: (project: ProjectRef) => Promise<string>;
  waitForCheckout: (worktreeRoot: string) => Promise<void>;
  directoryInsideCheckout: (directory: string, worktreeRoot: string) => Promise<boolean>;
};

const defaultDeps: WorktreeStartDirectoryDeps = {
  readProjectFolder: (project) => resolveGitRepositoryPrefix(project.path),
  waitForCheckout: waitForWorktreeGitReady,
  directoryInsideCheckout: async (directory, worktreeRoot) => {
    const result = await validateWorktreeDirectory(directory, worktreeRoot);
    return result.valid && result.insideWorktreeRoot;
  },
};

export const resolveStartDirectory = async (
  project: ProjectRef,
  worktreeRoot: string,
  deps: WorktreeStartDirectoryDeps = defaultDeps,
  isCurrentVisit = captureRuntimeInstance(),
): Promise<WorktreeStartDirectory> => {
  const root = normalizePath(worktreeRoot) ?? worktreeRoot;
  const atRoot: WorktreeStartDirectory = { directory: root, fallback: null };
  if (!isCurrentVisit()) return atRoot;

  let folder: string;
  try {
    folder = await deps.readProjectFolder(project);
  } catch (error) {
    if (!isCurrentVisit()) return atRoot;
    console.warn('Failed to read the project folder inside its repository:', error);
    return { directory: root, fallback: 'unknown', folder: null };
  }
  if (!folder || !isCurrentVisit()) return atRoot;

  try {
    await deps.waitForCheckout(root);
  } catch (error) {
    if (!isCurrentVisit()) return atRoot;
    throw error;
  }
  if (!isCurrentVisit()) return atRoot;
  const candidate = `${root}/${folder}`;
  try {
    const inside = await deps.directoryInsideCheckout(candidate, root);
    if (!isCurrentVisit()) return atRoot;
    return inside ? { directory: candidate, fallback: null } : { directory: root, fallback: 'missing', folder };
  } catch (error) {
    if (!isCurrentVisit()) return atRoot;
    console.warn('Failed to check the session start folder:', error);
    return { directory: root, fallback: 'unverified', folder };
  }
};

export const resolveWorktreeStartDirectory = async (project: ProjectRef, worktreeRoot: string, isCurrentVisit: () => boolean): Promise<string> => {
  const resolved = await resolveStartDirectory(project, worktreeRoot, defaultDeps, isCurrentVisit);
  if (resolved.fallback === null || !isCurrentVisit()) return resolved.directory;

  const dictionary = useI18nStore.getState().dictionary;
  if (resolved.fallback === 'unknown') {
    toast.warning(formatMessage(dictionary, 'session.newWorktree.toast.startFolderUnknown'));
  } else {
    toast.warning(formatMessage(
      dictionary,
      resolved.fallback === 'missing' ? 'session.newWorktree.toast.startFolderMissing' : 'session.newWorktree.toast.startFolderUnverified',
      { folder: resolved.folder ?? '' },
    ));
  }
  return resolved.directory;
};

export type CreatedWorktreeStartDeps = {
  resolve: (project: ProjectRef, worktreeRoot: string, isCurrentVisit: () => boolean) => Promise<string>;
  loadRemove: () => Promise<(project: ProjectRef, worktree: WorktreeMetadata) => Promise<void>>;
};

const createdWorktreeStartDeps: CreatedWorktreeStartDeps = {
  resolve: resolveWorktreeStartDirectory,
  loadRemove: async () => {
    const { removeProjectWorktree } = await import('@/lib/worktrees/worktreeManager');
    return async (project, worktree) => { await removeProjectWorktree(project, worktree, { deleteLocalBranch: true }); };
  },
};

export const resolveCreatedWorktreeStartDirectory = async (
  project: ProjectRef,
  worktree: WorktreeMetadata,
  isCurrentVisit: () => boolean,
  deps: CreatedWorktreeStartDeps = createdWorktreeStartDeps,
): Promise<string> => {
  try {
    return await deps.resolve(project, worktree.path, isCurrentVisit);
  } catch (error) {
    if (isCurrentVisit()) await deps.loadRemove().then(async (remove) => { if (isCurrentVisit()) await remove(project, worktree); }).catch((removalError) => {
      console.warn('Failed to remove a worktree whose checkout did not populate:', worktree.path, removalError);
    });
    throw error;
  }
};
