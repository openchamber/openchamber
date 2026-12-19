import { getGitBranches, getGitStatus, git, resolveGitPrimaryRoot } from '@/lib/gitApi';
import { normalizePath as normalizePathImpl } from '@/lib/pathNormalization';
import type { WorktreeMetadata } from '@/types/worktree';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { readWorktreeSubmoduleWork } from '@/lib/worktrees/submoduleWork';

const normalizePath = (value: string | null | undefined): string => normalizePathImpl(value) ?? '';

async function getWorktreeStatus(worktreePath: string): Promise<WorktreeMetadata['status']> {
  const normalizedPath = normalizePath(worktreePath);
  const status = await getGitStatus(normalizedPath);
  return {
    isDirty: !status.isClean,
    ahead: status.ahead,
    behind: status.behind,
    upstream: status.tracking,
    aheadBase: status.aheadBase ?? null,
  };
}

export type UncommittedChangesCheck = {
  outcome: 'clean' | 'dirty' | 'failed';
  unpushedSubmodules: string[];
  statusByPath: Map<string, NonNullable<WorktreeMetadata['status']>>;
};

export async function checkUncommittedChanges(worktreePaths: Iterable<string>): Promise<UncommittedChangesCheck> {
  const statusByPath: UncommittedChangesCheck['statusByPath'] = new Map();
  const unpushedSubmodules: string[] = [];
  let failed = false;
  let dirty = false;
  await Promise.all(Array.from(worktreePaths, async (path) => {
    try {
      const [status, submodules] = await Promise.all([getWorktreeStatus(path), readWorktreeSubmoduleWork(normalizePath(path))]);
      if (status) statusByPath.set(path, status);
      else failed = true;
      dirty ||= Boolean(status?.isDirty) || submodules.uncommitted.length > 0;
      unpushedSubmodules.push(...submodules.unpushed);
    } catch {
      failed = true;
    }
  }));
  return { outcome: failed ? 'failed' : dirty ? 'dirty' : 'clean', unpushedSubmodules, statusByPath };
}

export function canDeleteWorktreeWithoutConfirm(status: WorktreeMetadata['status']): boolean {
  return Boolean(status && !status.isDirty && (status.upstream || status.aheadBase) && status.ahead === 0);
}

export async function canDeleteWorktreeBranch(projectDirectory: string, worktree: Pick<WorktreeMetadata, 'path' | 'branch'>): Promise<boolean> {
  const branch = (worktree.branch ?? '').replace(/^refs\/heads\//, '').trim();
  if (!branch) return false;
  const worktreePath = normalizePath(worktree.path);
  try {
    const [checkouts, branches] = await Promise.all([
      git.worktree.list(projectDirectory),
      getGitBranches(projectDirectory, { remote: 'local' }),
    ]);
    const heldElsewhere = checkouts.some((checkout) => (
      normalizePath(checkout.path) !== worktreePath
      && checkout.branch.replace(/^refs\/heads\//, '') === branch
    ));
    return !heldElsewhere && !Object.values(branches.defaultBranches ?? {}).includes(branch);
  } catch {
    return false;
  }
}

const RESOLVED_ROOT_TTL_MS = 60_000;
const RESOLVED_ROOT_CACHE_MAX_ENTRIES = 500;
const RESOLVED_ROOT_CACHE_MAX_BYTES = 1024 * 1024;
const resolvedRootCache = new Map<string, { root: string; resolvedAt: number }>();
const inFlightRootResolves = new Map<string, Promise<string>>();
let resolveCacheEpoch = 0;

const resolvedRootEntryBytes = (directory: string, root: string): number => directory.length + root.length;

const setResolvedRootCacheEntry = (directory: string, root: string): void => {
  resolvedRootCache.delete(directory);
  resolvedRootCache.set(directory, { root, resolvedAt: Date.now() });

  let totalBytes = 0;
  for (const [key, entry] of resolvedRootCache) {
    totalBytes += resolvedRootEntryBytes(key, entry.root);
  }

  while (
    resolvedRootCache.size > RESOLVED_ROOT_CACHE_MAX_ENTRIES ||
    (totalBytes > RESOLVED_ROOT_CACHE_MAX_BYTES && resolvedRootCache.size > 1)
  ) {
    const oldest = resolvedRootCache.entries().next().value;
    if (!oldest) {
      break;
    }
    totalBytes -= resolvedRootEntryBytes(oldest[0], oldest[1].root);
    resolvedRootCache.delete(oldest[0]);
  }
};

export function invalidateResolvedProjectRootCache(directory?: string): void {
  resolveCacheEpoch += 1;
  if (typeof directory === 'string' && directory) {
    const normalized = normalizePath(directory);
    resolvedRootCache.delete(normalized);
    inFlightRootResolves.delete(normalized);
    return;
  }
  resolvedRootCache.clear();
  inFlightRootResolves.clear();
}

const computeProjectRoot = async (directory: string): Promise<string> => {
  return resolveGitPrimaryRoot(directory).catch(() => directory);
};

export const resolveProjectRoot = async (directory: string): Promise<string> => {
  const cached = resolvedRootCache.get(directory);
  if (cached && Date.now() - cached.resolvedAt < RESOLVED_ROOT_TTL_MS) {
    resolvedRootCache.delete(directory);
    resolvedRootCache.set(directory, cached);
    return cached.root;
  }
  if (cached) {
    resolvedRootCache.delete(directory);
  }

  const inflight = inFlightRootResolves.get(directory);
  if (inflight) {
    return inflight;
  }

  const startEpoch = resolveCacheEpoch;
  const promise = computeProjectRoot(directory)
    .then((root) => {
      if (resolveCacheEpoch === startEpoch) {
        setResolvedRootCacheEntry(directory, root);
      }
      return root;
    })
    .catch(() => directory)
    .finally(() => {
      if (inFlightRootResolves.get(directory) === promise) {
        inFlightRootResolves.delete(directory);
      }
    });

  inFlightRootResolves.set(directory, promise);
  return promise;
};

export async function getRootBranch(
  projectDirectory: string,
  options?: { knownBranch?: string },
): Promise<string> {
  const isCurrent = captureRuntimeInstance();
  const normalizedPath = normalizePath(projectDirectory);
  if (!normalizedPath) {
    return 'HEAD';
  }

  try {
    const projectRoot = await resolveProjectRoot(normalizedPath).catch(() => normalizedPath);
    if (!isCurrent()) throw new Error('Runtime instance changed');

    const knownBranch = options?.knownBranch?.trim();
    if (knownBranch && projectRoot === normalizedPath) {
      return knownBranch;
    }

    const status = await getGitStatus(projectRoot);
    if (!isCurrent()) throw new Error('Runtime instance changed');
    const branch = typeof status.current === 'string' ? status.current.trim() : '';
    return branch || 'HEAD';
  } catch {
    if (!isCurrent()) throw new Error('Runtime instance changed');
    return 'HEAD';
  }
}
