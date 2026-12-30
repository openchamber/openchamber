import React from 'react';
import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import type {
  GitStatus,
  GitBranch,
  GitBranchListOptions,
  GitLogResponse,
  GitIdentitySummary,
  GitFileDiffResponse,
  GitSubmoduleState,
} from '@/lib/api/types';
import { getDeferredSafeStorage, listStorageKeys } from '@/stores/utils/safeStorage';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { GitDirectoriesUnsupportedError, listGitDirectories, type GitDirectoriesListing } from '@/lib/gitDirectories';
import { beginDiffRead, dropIdleDiffReads, inFlightDiffReads } from './gitDiffReads';
import { mergeGitStatus } from './gitStatusMerge';
import { answerStatusRead, awaitsFirstStatus, type StatusReadOutcome } from './gitStatusRead';
import { selectAutoNestedRepoExclusions, selectNestedRepos, type NestedRepoDiscoveryEntry } from './nestedRepoDiscovery';
import { notifyGitStatusInvalidated, subscribeGitStatusInvalidations, type GitStatusChange } from '@/lib/gitStatusInvalidation';
import { GitRepositoryUnreadableError } from '@/lib/gitRepositoryUnreadable';
import { getWorktreeBootstrapState } from '@/lib/worktrees/worktreeBootstrap';

const LOG_STALE_THRESHOLD = 10000;
const REPO_CHECK_STALE_THRESHOLD = 60_000;
const STATUS_STALE_THRESHOLD = 5_000;
const BRANCHES_STALE_THRESHOLD = 30_000;
const IDENTITY_STALE_THRESHOLD = 60_000;
const DIFF_PREFETCH_MAX_FILES = 25;
const DIFF_PREFETCH_FOCUS_MAX_FILES = 40;
const DIFF_PREFETCH_CONCURRENCY = 2;
const DIFF_PREFETCH_TIMEOUT_MS = 15000;
const DIFF_PREFETCH_LARGE_FILE_THRESHOLD = 500;

const DIFF_CACHE_MAX_ENTRIES = 30;
const DIFF_CACHE_MAX_TOTAL_SIZE_BYTES = 20 * 1024 * 1024;
const DIFF_CACHE_MAX_GLOBAL_ENTRIES = 200;
type GitStatusFetchMode = 'full' | 'light';
type GitStatusRequestOptions = { mode?: 'light'; fresh?: boolean };

export type { NestedRepoDiscovery } from './nestedRepoDiscovery';

type CachedGitDiff = {
  original: string;
  modified: string;
  isBinary?: boolean;
  submodule: GitSubmoduleState | null;
};

type CachedGitDiffEntry = CachedGitDiff & { fetchedAt: number; sizeBytes: number };

interface DirectoryGitState {
  isGitRepo: boolean | null;
  repoUnreadable: string | null;
  status: GitStatus | null;
  linesOwed: boolean;
  branches: GitBranch | null;
  log: GitLogResponse | null;
  identity: GitIdentitySummary | null;
  diffCache: Map<string, CachedGitDiffEntry>;
  indexRevision: number;
  lastRepoCheckAt: number;
  lastStatusFetch: number;
  lastStatusChange: number;
  lastLogFetch: number;
  lastBranchesFetch: number;
  lastIdentityFetch: number;
  logMaxCount: number;
  askedRemoteOnlyBranches: string[];
  isLoadingStatus: boolean;
  isLoadingLog: boolean;
  isLoadingBranches: boolean;
  isLoadingIdentity: boolean;
}

interface GitStore {
  runtimeKey: string;
  directories: Map<string, DirectoryGitState>;

  activeDirectory: string | null;

  setActiveDirectory: (directory: string | null) => void;
  getDirectoryState: (directory: string) => DirectoryGitState | null;

  fetchStatus: (directory: string, git: GitAPI, options?: { silent?: boolean; mode?: 'light'; force?: boolean; throwOnError?: boolean }) => Promise<boolean>;
  fetchBranches: (directory: string, git: GitAPI, options?: { remote?: 'live' }) => Promise<void>;
  isAskingRemotes: (directory: string) => boolean;
  fetchLog: (directory: string, git: GitAPI, maxCount?: number) => Promise<void>;
  fetchIdentity: (directory: string, git: GitAPI) => Promise<void>;
  fetchAll: (directory: string, git: GitAPI, options?: { force?: boolean; silentIfCached?: boolean }) => Promise<void>;

  ensureStatus: (directory: string, git: GitAPI) => Promise<void>;
  ensureAll: (directory: string, git: GitAPI) => Promise<void>;
  moveStatusPathsOptimistically: (directory: string, paths: string[], direction: 'stage' | 'unstage') => GitStatus | null;
  restoreStatus: (directory: string, status: GitStatus | null) => void;
  bumpIndexRevision: (directory: string) => void;

  getDiff: (directory: string, filePath: string) => CachedGitDiff & { fetchedAt: number } | null;
  setDiff: (directory: string, filePath: string, diff: CachedGitDiff, expectedRuntimeKey?: string) => void;
  clearDiffCache: (directory: string, filePaths?: string[]) => void;
  fetchAllDiffs: (directory: string, git: GitAPI) => Promise<void>;
  prefetchDiffs: (directory: string, git: GitAPI, filePaths: string[], options?: { maxFiles?: number }) => Promise<void>;
  beginDiffRead: (directory: string, filePath: string) => () => void;

  setLogMaxCount: (directory: string, maxCount: number) => void;

  nestedReposByRoot: Map<string, NestedRepoDiscoveryEntry>;
  nestedRepoSelection: Map<string, string>;
  autoNestedRepoSelections: Set<string>;
  staleClearedSelections: Map<string, Set<string>>;
  ensureNestedRepos: (root: string, options?: { force?: boolean }) => Promise<void>;
  selectNestedRepo: (root: string, repository: string, options?: { persist?: boolean }) => void;
  clearNestedRepoSelection: (root: string) => void;

  recheckRepository: (directory: string, git: GitAPI) => Promise<boolean>;

  refresh: (git: GitAPI, options?: { force?: boolean }) => Promise<void>;
  resetForRuntimeSwitch: (runtimeKey: string) => void;
}


interface GitAPI {
  checkIsGitRepository: (directory: string) => Promise<boolean>;
  getGitStatus: (directory: string, options?: GitStatusRequestOptions) => Promise<GitStatus>;
  getGitBranches: (directory: string, options?: GitBranchListOptions) => Promise<GitBranch>;
  getGitLog?: (directory: string, options?: { maxCount?: number }) => Promise<GitLogResponse>;
  getCurrentGitIdentity?: (directory: string) => Promise<GitIdentitySummary | null>;
  getGitFileDiff?: (directory: string, options: { path: string; staged?: boolean; previousPath?: string }) => Promise<GitFileDiffResponse>;
}

const diffFetchGenerationByDirectory = new Map<string, number>();
const inFlightStatusFetches = new Map<string, { promise: Promise<StatusReadOutcome>; statusMutationRevision: number }>();
const inFlightEnsureAllByDirectory = new Map<string, Promise<void>>();
const unreadableReadsInARow = new Map<string, number>();
const directoriesAskingRemotes = new Set<string>();
const inFlightNestedRepoDiscovery = new Map<string, Promise<void>>();
const requestGenerationByChannel = new Map<string, number>();
const statusMutationRevisionByDirectory = new Map<string, number>();
const lastGitActionRevisionByDirectory = new Map<string, number>();
let gitRuntimeGeneration = 0;
let activeGitRuntimeKey = getRuntimeKey();

const runtimeDirectoryKey = (runtimeKey: string, directory: string) =>
  JSON.stringify([runtimeKey, directory.trim()]);
const getStatusFetchKey = (runtimeKey: string, directory: string, mode: GitStatusFetchMode): string =>
  JSON.stringify([runtimeKey, directory, mode]);
const channelKey = (runtimeKey: string, directory: string, channel: string) =>
  JSON.stringify([runtimeKey, directory, channel]);

type GitRequestToken = {
  runtimeKey: string;
  runtimeGeneration: number;
  channelKey: string;
  requestGeneration: number;
  statusMutationRevision?: number;
};

const startRequest = (directory: string, channel: string, includeStatusMutation = false): GitRequestToken => {
  const runtimeKey = getRuntimeKey();
  const key = channelKey(runtimeKey, directory, channel);
  const requestGeneration = (requestGenerationByChannel.get(key) ?? 0) + 1;
  requestGenerationByChannel.set(key, requestGeneration);
  return {
    runtimeKey,
    runtimeGeneration: gitRuntimeGeneration,
    channelKey: key,
    requestGeneration,
    ...(includeStatusMutation ? { statusMutationRevision: getStatusMutationRevision(runtimeKey, directory) } : {}),
  };
};

const isSameRuntime = ({ runtimeKey, runtimeGeneration }: GitRequestToken): boolean =>
  runtimeKey === getRuntimeKey() && runtimeKey === activeGitRuntimeKey && runtimeGeneration === gitRuntimeGeneration;
const isRequestCurrent = (token: GitRequestToken, directory: string): boolean => (
  isSameRuntime(token)
  && requestGenerationByChannel.get(token.channelKey) === token.requestGeneration
  && (token.statusMutationRevision === undefined || token.statusMutationRevision === getStatusMutationRevision(token.runtimeKey, directory))
);
const isBehindFileEditsOnly = (token: GitRequestToken, directory: string): boolean => isSameRuntime(token)
  && (token.statusMutationRevision ?? 0) >= (lastGitActionRevisionByDirectory.get(runtimeDirectoryKey(token.runtimeKey, directory)) ?? 0);

const bumpStatusMutationRevision = (runtimeKey: string, directory: string, change: GitStatusChange = 'git-action'): void => {
  const key = runtimeDirectoryKey(runtimeKey, directory);
  const revision = getStatusMutationRevision(runtimeKey, directory) + 1;
  statusMutationRevisionByDirectory.set(key, revision);
  if (change === 'git-action') lastGitActionRevisionByDirectory.set(key, revision);
};

const getStatusMutationRevision = (runtimeKey: string, directory: string): number =>
  statusMutationRevisionByDirectory.get(runtimeDirectoryKey(runtimeKey, directory)) ?? 0;

subscribeGitStatusInvalidations((directory, runtimeKey = getRuntimeKey(), change) => bumpStatusMutationRevision(runtimeKey, directory, change));

const getDiffFetchGeneration = (directory: string): number =>
  diffFetchGenerationByDirectory.get(runtimeDirectoryKey(getRuntimeKey(), directory)) ?? 0;

const bumpDiffFetchGeneration = (directory: string): number => {
  const next = getDiffFetchGeneration(directory) + 1;
  diffFetchGenerationByDirectory.set(runtimeDirectoryKey(getRuntimeKey(), directory), next);
  return next;
};

const getInFlightDiffs = (directory: string): Set<string> => inFlightDiffReads(runtimeDirectoryKey(getRuntimeKey(), directory));

const createEmptyDirectoryState = (): DirectoryGitState => ({
  isGitRepo: null,
  repoUnreadable: null,
  status: null,
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: 0,
  lastStatusFetch: 0,
  lastStatusChange: 0,
  lastLogFetch: 0,
  lastBranchesFetch: 0,
  lastIdentityFetch: 0,
  logMaxCount: 25,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: false,
  isLoadingLog: false,
  isLoadingBranches: false,
  isLoadingIdentity: false,
});

const GIT_BRANCH_CACHE_INDEX_KEY = 'oc.gitBranchCache.v3';
const GIT_BRANCH_CACHE_ENTRY_PREFIX = 'oc.gitBranchCache.v3:';
const RETIRED_BRANCH_CACHE_KEYS = ['oc.gitBranchCache', 'oc.gitBranchCache.v2'];
const MAX_BRANCH_CACHE_RUNTIMES = 8;
const MAX_BRANCH_CACHE_DIRECTORIES = 50;
type BranchCacheIndex = {
  version: 3;
  runtimes: Record<string, { updatedAt: number; directories: Record<string, number> }>;
};

const branchCacheEntryKey = (runtimeKey: string, directory: string): string =>
  `${GIT_BRANCH_CACHE_ENTRY_PREFIX}${JSON.stringify([runtimeKey, directory])}`;

const newestFirst = <T>(entries: Record<string, T>, updatedAt: (value: T) => number, limit: number) => {
  const sorted = Object.entries(entries).sort(([, left], [, right]) => updatedAt(right) - updatedAt(left));
  return { kept: Object.fromEntries(sorted.slice(0, limit)), dropped: sorted.slice(limit) };
};

const readBranchCacheIndex = (): BranchCacheIndex => {
  const storage = getDeferredSafeStorage();
  for (const key of RETIRED_BRANCH_CACHE_KEYS) {
    if (storage.getItem(key) !== null) storage.removeItem(key);
  }
  try {
    const raw = storage.getItem(GIT_BRANCH_CACHE_INDEX_KEY);
    const parsed = raw ? JSON.parse(raw) as Partial<BranchCacheIndex> : null;
    if (parsed?.version === 3 && parsed.runtimes && typeof parsed.runtimes === 'object') {
      return { version: 3, runtimes: parsed.runtimes };
    }
  } catch {
    // An unreadable index starts over; a directory cached again overwrites its old entry.
  }
  return { version: 3, runtimes: {} };
};

const localBranchesOnly = (branches: GitBranch): GitBranch => {
  const isLocal = (name: string) => !name.startsWith('remotes/');
  return {
    ...branches,
    all: branches.all.filter(isLocal),
    branches: Object.fromEntries(Object.entries(branches.branches ?? {}).filter(([name]) => isLocal(name))),
  };
};

const writeCachedBranches = (runtimeKey: string, directory: string, branches: GitBranch): void => {
  if (!directory || !branches) return;
  try {
    const storage = getDeferredSafeStorage();
    const index = readBranchCacheIndex();
    const now = Date.now();
    const directories = newestFirst(
      { ...index.runtimes[runtimeKey]?.directories, [directory]: now },
      (updatedAt) => updatedAt,
      MAX_BRANCH_CACHE_DIRECTORIES,
    );
    index.runtimes[runtimeKey] = { updatedAt: now, directories: directories.kept };
    const runtimes = newestFirst(index.runtimes, (runtime) => runtime.updatedAt, MAX_BRANCH_CACHE_RUNTIMES);
    index.runtimes = runtimes.kept;

    storage.setItem(branchCacheEntryKey(runtimeKey, directory), JSON.stringify(localBranchesOnly(branches)));
    storage.setItem(GIT_BRANCH_CACHE_INDEX_KEY, JSON.stringify(index));
    for (const [dropped] of directories.dropped) storage.removeItem(branchCacheEntryKey(runtimeKey, dropped));
    for (const [droppedRuntime, runtime] of runtimes.dropped) {
      for (const dropped of Object.keys(runtime.directories)) storage.removeItem(branchCacheEntryKey(droppedRuntime, dropped));
    }
  } catch {
    // quota / serialization — ignore; live fetch still refreshes the store
  }
};

const readCachedBranches = (runtimeKey: string, directory: string): GitBranch | null => {
  try {
    const raw = getDeferredSafeStorage().getItem(branchCacheEntryKey(runtimeKey, directory));
    return raw ? JSON.parse(raw) as GitBranch : null;
  } catch {
    return null;
  }
};

const removeUnindexedBranchCacheEntries = (index: BranchCacheIndex): void => {
  try {
    const storage = getDeferredSafeStorage();
    const indexed = new Set<string>();
    for (const [runtime, { directories }] of Object.entries(index.runtimes)) {
      for (const directory of Object.keys(directories)) indexed.add(branchCacheEntryKey(runtime, directory));
    }
    for (const key of listStorageKeys(storage)) {
      if (key.startsWith(GIT_BRANCH_CACHE_ENTRY_PREFIX) && !indexed.has(key)) storage.removeItem(key);
    }
  } catch {
    // Storage that cannot be listed keeps its entries; the next seed tries again.
  }
};

const seedDirectoriesFromBranchCache = (runtimeKey: string): Map<string, DirectoryGitState> => {
  const directories = new Map<string, DirectoryGitState>();
  const index = readBranchCacheIndex();
  removeUnindexedBranchCacheEntries(index);
  const cached = index.runtimes[runtimeKey]?.directories ?? {};
  for (const directory of Object.keys(cached)) {
    const branches = directory ? readCachedBranches(runtimeKey, directory) : null;
    if (!directory || !branches || !Array.isArray(branches.all)) continue;
    directories.set(directory, { ...createEmptyDirectoryState(), isGitRepo: true, branches });
  }
  return directories;
};

const GIT_NESTED_REPO_SELECTION_KEY = 'oc.gitNestedRepoSelection.v1';
const MAX_NESTED_REPO_RUNTIMES = 8;
const MAX_NESTED_REPO_ROOTS = 50;
type NestedRepoSelectionEnvelope = {
  version: 2;
  runtimes: Record<string, { updatedAt: number; roots: Record<string, string> }>;
};

const emptyNestedRepoSelection = (): NestedRepoSelectionEnvelope => ({ version: 2, runtimes: {} });

const readNestedRepoSelectionEnvelope = (): NestedRepoSelectionEnvelope => {
  try {
    const storage = getDeferredSafeStorage();
    const raw = storage.getItem(GIT_NESTED_REPO_SELECTION_KEY);
    const parsed = raw ? JSON.parse(raw) as Partial<NestedRepoSelectionEnvelope> : emptyNestedRepoSelection();
    return parsed?.version === 2 && parsed.runtimes && typeof parsed.runtimes === 'object'
      ? { version: 2, runtimes: parsed.runtimes }
      : emptyNestedRepoSelection();
  } catch {
    return emptyNestedRepoSelection();
  }
};

const writeCachedNestedRepoSelection = (runtimeKey: string, roots: Record<string, string>): void => {
  try {
    const envelope = readNestedRepoSelectionEnvelope();
    const now = Date.now();
    const boundedRoots = Object.fromEntries(
      Object.entries(roots).slice(0, MAX_NESTED_REPO_ROOTS)
    );
    envelope.runtimes[runtimeKey] = { updatedAt: now, roots: boundedRoots };
    envelope.runtimes = Object.fromEntries(
      Object.entries(envelope.runtimes).sort(([, left], [, right]) => right.updatedAt - left.updatedAt).slice(0, MAX_NESTED_REPO_RUNTIMES),
    );
    getDeferredSafeStorage().setItem(GIT_NESTED_REPO_SELECTION_KEY, JSON.stringify(envelope));
  } catch {
    // quota / serialization — ignore; the selection still lives in memory
  }
};

const seedNestedRepoSelection = (runtimeKey: string): Map<string, string> => {
  const roots = readNestedRepoSelectionEnvelope().runtimes[runtimeKey]?.roots ?? {};
  return new Map(Object.entries(roots).filter(([root, repository]) => root && repository));
};

const evictDiffCacheIfNeeded = (
  diffCache: Map<string, CachedGitDiffEntry>,
  maxEntries: number = DIFF_CACHE_MAX_ENTRIES,
  maxTotalSize: number = DIFF_CACHE_MAX_TOTAL_SIZE_BYTES
): Map<string, CachedGitDiffEntry> => {
  let totalSize = 0;
  for (const entry of diffCache.values()) {
    totalSize += entry.sizeBytes;
  }

  if (diffCache.size <= maxEntries && totalSize <= maxTotalSize) {
    return diffCache;
  }

  const entries = Array.from(diffCache.entries())
    .sort((a, b) => a[1].fetchedAt - b[1].fetchedAt);

  const newCache = new Map<string, CachedGitDiffEntry>();
  let newTotalSize = 0;

  for (let i = entries.length - 1; i >= 0; i--) {
    const [path, entry] = entries[i];

    if (newCache.size >= maxEntries) break;
    if (newTotalSize + entry.sizeBytes > maxTotalSize) continue;

    newCache.set(path, entry);
    newTotalSize += entry.sizeBytes;
  }

  return newCache;
};

const diffEntrySize = (entry: { original: string; modified: string }): number => {
  const encoder = new TextEncoder();
  return encoder.encode(entry.original ?? '').byteLength + encoder.encode(entry.modified ?? '').byteLength;
};

const evictGlobalDiffCachesIfNeeded = (directories: Map<string, DirectoryGitState>): Map<string, DirectoryGitState> => {
  const entries: Array<{ directory: string; path: string; fetchedAt: number; size: number }> = [];
  let totalSize = 0;
  for (const [directory, state] of directories) {
    for (const [path, entry] of state.diffCache) {
      entries.push({ directory, path, fetchedAt: entry.fetchedAt, size: entry.sizeBytes });
      totalSize += entry.sizeBytes;
    }
  }
  if (entries.length <= DIFF_CACHE_MAX_GLOBAL_ENTRIES && totalSize <= DIFF_CACHE_MAX_TOTAL_SIZE_BYTES) return directories;

  const next = new Map(directories);
  entries.sort((left, right) => left.fetchedAt - right.fetchedAt);
  let count = entries.length;
  for (const entry of entries) {
    if (count <= DIFF_CACHE_MAX_GLOBAL_ENTRIES && totalSize <= DIFF_CACHE_MAX_TOTAL_SIZE_BYTES) break;
    const state = next.get(entry.directory);
    if (!state?.diffCache.has(entry.path)) continue;
    const diffCache = new Map(state.diffCache);
    diffCache.delete(entry.path);
    next.set(entry.directory, { ...state, diffCache });
    count -= 1;
    totalSize -= entry.size;
  }
  return next;
};

const haveDiffStatsChanged = (
  previous?: GitStatus['diffStats'],
  next?: GitStatus['diffStats']
): boolean => {
  if (!previous && !next) return false;
  if (!previous || !next) return true;

  for (const scope of ['staged', 'working'] as const) {
    const previousScope = previous[scope] ?? {};
    const nextScope = next[scope] ?? {};
    const paths = new Set([...Object.keys(previousScope), ...Object.keys(nextScope)]);
    for (const path of paths) {
      const prevEntry = previousScope[path];
      const nextEntry = nextScope[path];

      if (!prevEntry && !nextEntry) continue;
      if (!prevEntry || !nextEntry) return true;
      if (
        prevEntry.insertions !== nextEntry.insertions ||
        prevEntry.deletions !== nextEntry.deletions
      ) {
        return true;
      }
    }
  }

  return false;
};

const haveRemoteComparisonChanged = (
  previous?: GitStatus['upstreamComparison'],
  next?: GitStatus['upstreamComparison']
): boolean => {
  if (!previous && !next) return false;
  if (!previous || !next) return true;

  return (
    previous.remote !== next.remote
    || previous.branch !== next.branch
    || previous.ahead !== next.ahead
    || previous.behind !== next.behind
  );
};

const hasStatusChanged = (oldStatus: GitStatus | null, newStatus: GitStatus | null): boolean => {
  if (!oldStatus && !newStatus) return false;
  if (!oldStatus || !newStatus) return true;

  const oldFiles = oldStatus.files ?? [];
  const newFiles = newStatus.files ?? [];

  if (oldFiles.length !== newFiles.length) return true;
  if (oldStatus.ahead !== newStatus.ahead) return true;
  if (oldStatus.behind !== newStatus.behind) return true;
  if (oldStatus.current !== newStatus.current) return true;
  if (oldStatus.tracking !== newStatus.tracking) return true;
  if (oldStatus.isClean !== newStatus.isClean) return true;
  if (oldStatus.unborn !== newStatus.unborn || oldStatus.headCommit !== newStatus.headCommit) return true;
  if (
    newStatus.upstreamComparison !== undefined
    && haveRemoteComparisonChanged(oldStatus.upstreamComparison, newStatus.upstreamComparison)
  ) {
    return true;
  }

  const oldPaths = new Set(oldFiles.map(f => `${f.path}:${f.index}:${f.working_dir}`));
  for (const file of newFiles) {
    if (!oldPaths.has(`${file.path}:${file.index}:${file.working_dir}`)) {
      return true;
    }
  }

  if (newStatus.diffStats !== undefined && haveDiffStatsChanged(oldStatus.diffStats, newStatus.diffStats)) return true;

  return false;
};

const getChangedFilePaths = (oldStatus: GitStatus | null, newStatus: GitStatus | null, linesWereOwed: boolean): Set<string> => {
  const changed = new Set<string>();
  if (!newStatus) return changed;

  const oldFiles = oldStatus?.files ?? [];
  const newFiles = newStatus.files ?? [];

  const oldFileMap = new Map(oldFiles.map((f) => [f.path, f] as const));
  const newFileMap = new Map(newFiles.map((f) => [f.path, f] as const));

  const allFilePaths = new Set<string>([...oldFileMap.keys(), ...newFileMap.keys()]);
  for (const filePath of allFilePaths) {
    const oldFile = oldFileMap.get(filePath);
    const newFile = newFileMap.get(filePath);

    if (!oldFile || !newFile) {
      changed.add(filePath);
      continue;
    }

    if (oldFile.index !== newFile.index || oldFile.working_dir !== newFile.working_dir) {
      changed.add(filePath);
      continue;
    }
  }

  if (newStatus.diffStats !== undefined && !linesWereOwed) {
    const oldStats = oldStatus?.diffStats;
    const newStats = newStatus.diffStats;

    for (const scope of ['staged', 'working'] as const) {
      const oldScope = oldStats?.[scope] ?? {};
      const newScope = newStats[scope] ?? {};
      const allStatPaths = new Set<string>([...Object.keys(oldScope), ...Object.keys(newScope)]);

      for (const filePath of allStatPaths) {
        const oldEntry = oldScope[filePath];
        const newEntry = newScope[filePath];

        if (!oldEntry || !newEntry) {
          changed.add(filePath);
          continue;
        }

        if (oldEntry.insertions !== newEntry.insertions || oldEntry.deletions !== newEntry.deletions) {
          changed.add(filePath);
        }
      }
    }
  }

  return changed;
};

const hasIndexStatusChanged = (oldStatus: GitStatus | null, newStatus: GitStatus | null): boolean => {
  if (!oldStatus && !newStatus) return false;
  if (!oldStatus || !newStatus) return true;

  const oldFiles = oldStatus.files ?? [];
  const newFiles = newStatus.files ?? [];
  const normalizeIndexStatus = (value?: string | null): string => {
    const trimmed = value?.trim() ?? '';
    return trimmed === '?' ? '' : trimmed;
  };

  const oldIndexByPath = new Map(oldFiles.map((file) => [file.path, normalizeIndexStatus(file.index)] as const));
  const newIndexByPath = new Map(newFiles.map((file) => [file.path, normalizeIndexStatus(file.index)] as const));
  const paths = new Set<string>([...oldIndexByPath.keys(), ...newIndexByPath.keys()]);

  for (const path of paths) {
    if ((oldIndexByPath.get(path) ?? '') !== (newIndexByPath.get(path) ?? '')) {
      return true;
    }
  }

  return false;
};

const isBlankStatusCode = (value?: string | null): boolean => !value || value.trim().length === 0;
const isConflictStatusCode = (value?: string | null): boolean => (value || '').trim() === 'U';

const toStagedStatusFile = (file: GitStatus['files'][number]): GitStatus['files'][number] => {
  const index = (file.index || '').trim();
  const workingDir = (file.working_dir || '').trim();

  if (isConflictStatusCode(index) || isConflictStatusCode(workingDir)) {
    return file;
  }

  const nextIndex = index === '?' || workingDir === '?'
    ? 'A'
    : index || workingDir || ' ';

  return {
    ...file,
    index: nextIndex,
    working_dir: ' ',
  };
};

const toUnstagedStatusFile = (file: GitStatus['files'][number]): GitStatus['files'][number] => {
  const index = (file.index || '').trim();
  const workingDir = (file.working_dir || '').trim();

  if (isConflictStatusCode(index) || isConflictStatusCode(workingDir)) {
    return file;
  }

  const nextWorkingDir = workingDir || (index === 'A' || index === '?' ? '?' : index) || ' ';

  return {
    ...file,
    index: ' ',
    working_dir: nextWorkingDir,
  };
};

const isCleanStatusFile = (file: GitStatus['files'][number]): boolean =>
  isBlankStatusCode(file.index) && isBlankStatusCode(file.working_dir);

const moveDiffStatsScope = (
  diffStats: NonNullable<GitStatus['diffStats']>,
  paths: Set<string>,
  direction: 'stage' | 'unstage',
): NonNullable<GitStatus['diffStats']> => {
  const staged = { ...diffStats.staged };
  const working = { ...diffStats.working };
  const [from, to] = direction === 'stage'
    ? [working, staged] as const
    : [staged, working] as const;

  let moved = false;
  for (const path of paths) {
    const entry = from[path];
    if (!entry) continue;
    delete from[path];
    const existing = to[path];
    to[path] = {
      insertions: (existing?.insertions ?? 0) + entry.insertions,
      deletions: (existing?.deletions ?? 0) + entry.deletions,
    };
    moved = true;
  }

  return moved ? { staged, working } : diffStats;
};

const initialGitRuntimeKey = activeGitRuntimeKey;

export const useGitStore = create<GitStore>()(
  devtools(
    (set, get) => ({
      runtimeKey: initialGitRuntimeKey,
      directories: seedDirectoriesFromBranchCache(initialGitRuntimeKey),
      activeDirectory: null,
      nestedReposByRoot: new Map(),
      nestedRepoSelection: seedNestedRepoSelection(initialGitRuntimeKey),
      autoNestedRepoSelections: new Set(),
      staleClearedSelections: new Map(),

      resetForRuntimeSwitch: (runtimeKey) => {
        gitRuntimeGeneration += 1;
        activeGitRuntimeKey = runtimeKey;
        requestGenerationByChannel.clear();
        statusMutationRevisionByDirectory.clear();
        lastGitActionRevisionByDirectory.clear();
        inFlightStatusFetches.clear();
        inFlightEnsureAllByDirectory.clear();
        directoriesAskingRemotes.clear();
        inFlightNestedRepoDiscovery.clear();
        unreadableReadsInARow.clear();
        dropIdleDiffReads();
        diffFetchGenerationByDirectory.clear();
        set({
          runtimeKey,
          directories: seedDirectoriesFromBranchCache(runtimeKey),
          activeDirectory: null,
          nestedReposByRoot: new Map(),
          nestedRepoSelection: seedNestedRepoSelection(runtimeKey),
          autoNestedRepoSelections: new Set(),
          staleClearedSelections: new Map(),
        });
      },

      setActiveDirectory: (directory) => {
        const { activeDirectory, directories } = get();
        if (activeDirectory === directory) return;

        if (activeDirectory) {
          bumpDiffFetchGeneration(activeDirectory);
        }
        if (directory) {
          bumpDiffFetchGeneration(directory);
        }

        if (directory && !directories.has(directory)) {
          const newDirectories = new Map(directories);
          newDirectories.set(directory, createEmptyDirectoryState());
          set({ activeDirectory: directory, directories: newDirectories });
        } else {
          set({ activeDirectory: directory });
        }
      },

      getDirectoryState: (directory) => {
        return get().directories.get(directory) ?? null;
      },

      fetchStatus: async (directory, git, options = {}) => {
        if (getWorktreeBootstrapState(directory)?.status === 'pending') {
          return false;
        }
        const statusFetchMode: GitStatusFetchMode = options.mode ?? 'full';
        const runtimeKey = getRuntimeKey();
        const statusFetchKey = getStatusFetchKey(runtimeKey, directory, statusFetchMode);
        const statusMutationRevision = getStatusMutationRevision(runtimeKey, directory);
        if (!options.force) {
          const existing = inFlightStatusFetches.get(statusFetchKey)
            ?? (statusFetchMode === 'light' ? inFlightStatusFetches.get(getStatusFetchKey(runtimeKey, directory, 'full')) : undefined);
          if (existing && existing.statusMutationRevision === statusMutationRevision) {
            return answerStatusRead(existing.promise, options.throwOnError);
          }
        }

        const token = startRequest(directory, 'status', true);
        const fetchPromise = (async (): Promise<StatusReadOutcome> => {
          const loadingToken = options.silent ? null : startRequest(directory, 'visible status');
          const { directories } = get();
          let dirState = directories.get(directory);

          if (!dirState) {
            dirState = createEmptyDirectoryState();
          }

          if (loadingToken) {
            const newDirectories = new Map(get().directories);
            const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
            newDirectories.set(directory, { ...d, isLoadingStatus: true });
            set({ directories: newDirectories });
          }

          let statusChanged = false;
          let failure: StatusReadOutcome['failure'];

          try {
            const now = Date.now();
            const shouldProbeRepository =
              dirState.isGitRepo === null ||
              dirState.isGitRepo === undefined ||
              now - (dirState.lastRepoCheckAt || 0) > REPO_CHECK_STALE_THRESHOLD;

            let isRepo = dirState.isGitRepo === true;
            if (shouldProbeRepository) {
              isRepo = await git.checkIsGitRepository(directory);
              if (!isRequestCurrent(token, directory)) return { changed: false };
            }

            if (!isRepo) {
              unreadableReadsInARow.delete(runtimeDirectoryKey(getRuntimeKey(), directory));
              const newDirectories = new Map(get().directories);
              const currentDirState = newDirectories.get(directory) ?? dirState;
              newDirectories.set(directory, {
                ...currentDirState,
                isGitRepo: false,
                repoUnreadable: null,
                status: null,
                linesOwed: false,
                lastRepoCheckAt: now,
                lastStatusFetch: now,
              });
              set({ directories: newDirectories });
              return { changed: false };
            }

            let statusOptions: GitStatusRequestOptions | undefined;
            if (options.mode || options.force) {
              statusOptions = {};
              if (options.mode) statusOptions.mode = options.mode;
              if (options.force) statusOptions.fresh = true;
            }
            const newStatus = await git.getGitStatus(directory, statusOptions);
            unreadableReadsInARow.delete(runtimeDirectoryKey(getRuntimeKey(), directory));
            if (getWorktreeBootstrapState(directory)?.status === 'pending') return { changed: false };
            const latestState = get().directories.get(directory) ?? createEmptyDirectoryState();
            const isCurrent = isRequestCurrent(token, directory);
            if (!isCurrent && !(isBehindFileEditsOnly(token, directory) && awaitsFirstStatus(latestState))) return { changed: false };
            const light = statusFetchMode === 'light';
            const mergedStatus = mergeGitStatus(latestState.status, newStatus, light);
            const linesOwed = light && (latestState.status === null || latestState.linesOwed);
            if (hasStatusChanged(latestState.status, mergedStatus)) {
              statusChanged = true;
              const newDirectories = new Map(get().directories);
              const currentDirState = newDirectories.get(directory) ?? createEmptyDirectoryState();

              const changedPaths = getChangedFilePaths(currentDirState.status, newStatus, currentDirState.linesOwed);
              const indexStatusChanged = hasIndexStatusChanged(currentDirState.status, newStatus);

              const oldPaths = new Set((currentDirState.status?.files ?? []).map((f) => f.path));
              const newPaths = new Set((newStatus.files ?? []).map((f) => f.path));

              const nextDiffCache = new Map(currentDirState.diffCache);

              for (const oldPath of oldPaths) {
                if (!newPaths.has(oldPath)) {
                  nextDiffCache.delete(oldPath);
                }
              }

              for (const filePath of changedPaths) {
                nextDiffCache.delete(filePath);
              }

              const hasFileContentChange = changedPaths.size > 0;
              if (hasFileContentChange) {
                bumpDiffFetchGeneration(directory);
              }

              newDirectories.set(directory, {
                ...currentDirState,
                isGitRepo: true,
                repoUnreadable: null,
                status: mergedStatus,
                linesOwed,
                diffCache: nextDiffCache,
                indexRevision: indexStatusChanged ? currentDirState.indexRevision + 1 : currentDirState.indexRevision,
                lastRepoCheckAt: shouldProbeRepository ? now : currentDirState.lastRepoCheckAt,
                lastStatusFetch: isCurrent ? Date.now() : 0,
                lastStatusChange: hasFileContentChange ? Date.now() : currentDirState.lastStatusChange,
              });
              set({ directories: newDirectories });
            } else {
              const newDirectories = new Map(get().directories);
              const currentDirState = newDirectories.get(directory) ?? createEmptyDirectoryState();
              newDirectories.set(directory, {
                ...currentDirState,
                isGitRepo: true,
                repoUnreadable: null,
                linesOwed,
                lastRepoCheckAt: shouldProbeRepository ? now : currentDirState.lastRepoCheckAt,
                lastStatusFetch: Date.now(),
                lastStatusChange: currentDirState.lastStatusChange,
              });
              set({ directories: newDirectories });
            }
          } catch (error) {
            console.error('Failed to fetch git status:', error);
            const unreadable = error instanceof GitRepositoryUnreadableError ? error.message : null;
            if (unreadable !== null && isRequestCurrent(token, directory)) {
              const strikeKey = runtimeDirectoryKey(getRuntimeKey(), directory);
              const readsInARow = (unreadableReadsInARow.get(strikeKey) ?? 0) + 1;
              unreadableReadsInARow.set(strikeKey, readsInARow);
              const currentDirState = get().directories.get(directory) ?? createEmptyDirectoryState();
              if (currentDirState.isGitRepo !== true || !currentDirState.status || readsInARow > 1) {
                const newDirectories = new Map(get().directories);
                newDirectories.set(directory, { ...currentDirState, isGitRepo: null, repoUnreadable: unreadable, status: null, linesOwed: false });
                set({ directories: newDirectories });
              }
            }
            failure = { error };
          } finally {
            if (loadingToken && isRequestCurrent(loadingToken, directory)) {
              const newDirectories = new Map(get().directories);
              const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
              newDirectories.set(directory, { ...d, isLoadingStatus: false });
              set({ directories: newDirectories });
            }
          }

          return { changed: statusChanged, failure };
        })();

        inFlightStatusFetches.set(statusFetchKey, { promise: fetchPromise, statusMutationRevision });

        try {
          return await answerStatusRead(fetchPromise, options.throwOnError);
        } finally {
          if (inFlightStatusFetches.get(statusFetchKey)?.promise === fetchPromise) {
            inFlightStatusFetches.delete(statusFetchKey);
          }
        }
      },

      moveStatusPathsOptimistically: (directory, paths, direction) => {
        const normalizedPaths = new Set(paths.filter(Boolean));
        if (normalizedPaths.size === 0) {
          return null;
        }

        const { directories } = get();
        const dirState = directories.get(directory);
        const previousStatus = dirState?.status ?? null;
        if (!dirState || !previousStatus) {
          return previousStatus;
        }

        let didChange = false;
        const nextFiles: GitStatus['files'] = [];

        for (const file of previousStatus.files) {
          if (!normalizedPaths.has(file.path)) {
            nextFiles.push(file);
            continue;
          }

          const nextFile = direction === 'stage'
            ? toStagedStatusFile(file)
            : toUnstagedStatusFile(file);

          if (nextFile !== file) {
            didChange = true;
          }

          if (!isCleanStatusFile(nextFile)) {
            nextFiles.push(nextFile);
          } else {
            didChange = true;
          }
        }

        if (!didChange) {
          return previousStatus;
        }

        bumpStatusMutationRevision(get().runtimeKey, directory);

        const nextDiffStats = previousStatus.diffStats
          ? moveDiffStatsScope(previousStatus.diffStats, normalizedPaths, direction)
          : previousStatus.diffStats;

        const nextDirectories = new Map(directories);
        nextDirectories.set(directory, {
          ...dirState,
          status: {
            ...previousStatus,
            files: nextFiles,
            isClean: nextFiles.length === 0,
            diffStats: nextDiffStats,
          },
          indexRevision: dirState.indexRevision + 1,
          lastStatusChange: Date.now(),
        });
        set({ directories: nextDirectories });

        return previousStatus;
      },

      restoreStatus: (directory, status) => {
        const { directories } = get();
        const dirState = directories.get(directory);
        if (!dirState) {
          return;
        }

        bumpStatusMutationRevision(get().runtimeKey, directory);

        const nextDirectories = new Map(directories);
        nextDirectories.set(directory, {
          ...dirState,
          status,
          indexRevision: dirState.indexRevision + 1,
          lastStatusChange: Date.now(),
        });
        set({ directories: nextDirectories });
      },

      bumpIndexRevision: (directory) => {
        const { directories } = get();
        const dirState = directories.get(directory);
        if (!dirState) {
          return;
        }

        bumpStatusMutationRevision(get().runtimeKey, directory);

        const nextDirectories = new Map(directories);
        nextDirectories.set(directory, {
          ...dirState,
          indexRevision: dirState.indexRevision + 1,
        });
        set({ directories: nextDirectories });
      },

      fetchBranches: async (directory, git, options) => {
        const live = options?.remote === 'live';
        const liveKey = runtimeDirectoryKey(getRuntimeKey(), directory);
        const token = startRequest(directory, 'branches');
        {
          const newDirectories = new Map(get().directories);
          const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, { ...d, isLoadingBranches: true });
          set({ directories: newDirectories });
        }

        if (live) directoriesAskingRemotes.add(liveKey);
        try {
          const answer = await git.getGitBranches(directory, { remote: live ? 'live' : 'local' });
          const askedRemoteOnly = answer.all.filter((name) => name.startsWith('remotes/') && !answer.branches[name]);
          if (!isRequestCurrent(token, directory)) {
            const current = get().directories.get(directory);
            if (live && current && token.runtimeKey === getRuntimeKey()) {
              const newDirectories = new Map(get().directories);
              const branches = current.branches && { ...current.branches, all: [...new Set([...current.branches.all, ...askedRemoteOnly])] };
              newDirectories.set(directory, { ...current, branches, askedRemoteOnlyBranches: askedRemoteOnly });
              set({ directories: newDirectories });
            }
            return;
          }
          const newDirectories = new Map(get().directories);
          const dirState = newDirectories.get(directory) ?? createEmptyDirectoryState();
          const askedRemoteOnlyBranches = live ? askedRemoteOnly : dirState.askedRemoteOnlyBranches;
          const branches = live
            ? answer
            : { ...answer, all: [...new Set([...answer.all, ...askedRemoteOnlyBranches])] };
          newDirectories.set(directory, { ...dirState, branches, askedRemoteOnlyBranches, isLoadingBranches: false, lastBranchesFetch: Date.now() });
          set({ directories: newDirectories });
          writeCachedBranches(token.runtimeKey, directory, branches);
        } catch (error) {
          console.error('Failed to fetch git branches:', error);
          if (!isRequestCurrent(token, directory)) return;
          const newDirectories = new Map(get().directories);
          const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, { ...d, isLoadingBranches: false });
          set({ directories: newDirectories });
        } finally {
          if (live) directoriesAskingRemotes.delete(liveKey);
        }
      },

      isAskingRemotes: (directory) => directoriesAskingRemotes.has(runtimeDirectoryKey(getRuntimeKey(), directory)),

      fetchLog: async (directory, git, maxCount) => {
        const token = startRequest(directory, 'log');
        const { directories } = get();
        const dirState = directories.get(directory);
        const effectiveMaxCount = maxCount ?? dirState?.logMaxCount ?? 25;

        {
          const newDirectories = new Map(get().directories);
          const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, { ...d, isLoadingLog: true });
          set({ directories: newDirectories });
        }

        try {
          const log = git.getGitLog ? await git.getGitLog(directory, { maxCount: effectiveMaxCount }) : null;
          if (!isRequestCurrent(token, directory)) return;
          const newDirectories = new Map(get().directories);
          const currentDirState = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, {
            ...currentDirState,
            log,
            isLoadingLog: false,
            lastLogFetch: Date.now(),
            logMaxCount: effectiveMaxCount,
          });
          set({ directories: newDirectories });
        } catch (error) {
          console.error('Failed to fetch git log:', error);
          if (!isRequestCurrent(token, directory)) return;
          const newDirectories = new Map(get().directories);
          const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, { ...d, isLoadingLog: false });
          set({ directories: newDirectories });
        }
      },

      fetchIdentity: async (directory, git) => {
        const token = startRequest(directory, 'identity');
        {
          const newDirectories = new Map(get().directories);
          const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, { ...d, isLoadingIdentity: true });
          set({ directories: newDirectories });
        }

        try {
          const identity = git.getCurrentGitIdentity ? await git.getCurrentGitIdentity(directory) : null;
          if (!isRequestCurrent(token, directory)) return;
          const newDirectories = new Map(get().directories);
          const dirState = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, { ...dirState, identity, isLoadingIdentity: false, lastIdentityFetch: Date.now() });
          set({ directories: newDirectories });
        } catch (error) {
          console.error('Failed to fetch git identity:', error);
          if (!isRequestCurrent(token, directory)) return;
          const newDirectories = new Map(get().directories);
          const d = newDirectories.get(directory) ?? createEmptyDirectoryState();
          newDirectories.set(directory, { ...d, isLoadingIdentity: false });
          set({ directories: newDirectories });
        }
      },

      fetchAll: async (directory, git, options = {}) => {
        const { directories } = get();
        let dirState = directories.get(directory);

        if (!dirState) {
          dirState = createEmptyDirectoryState();
          const newDirectories = new Map(directories);
          newDirectories.set(directory, dirState);
          set({ directories: newDirectories });
        }

        const { force = false, silentIfCached = false } = options;
        const now = Date.now();

        await get().fetchStatus(directory, git, {
          silent: silentIfCached && Boolean(dirState?.status),
          force,
        });

        const updatedDirState = get().directories.get(directory);
        if (!updatedDirState?.isGitRepo) return;

        await get().fetchBranches(directory, git);

        const logAge = now - (updatedDirState.lastLogFetch || 0);
        if (force || logAge > LOG_STALE_THRESHOLD || !updatedDirState.log) {
          await get().fetchLog(directory, git);
        }

        await get().fetchIdentity(directory, git);


      },

      getDiff: (directory, filePath) => {
        const dirState = get().directories.get(directory);
        return dirState?.diffCache.get(filePath) ?? null;
      },

      setDiff: (directory, filePath, diff, expectedRuntimeKey) => {
        if (expectedRuntimeKey && expectedRuntimeKey !== get().runtimeKey) return;
        const sizeBytes = diffEntrySize(diff);
        if (sizeBytes > DIFF_CACHE_MAX_TOTAL_SIZE_BYTES) return;
        const newDirectories = new Map(get().directories);
        const dirState = newDirectories.get(directory) ?? createEmptyDirectoryState();
        const newDiffCache = new Map(dirState.diffCache);
        newDiffCache.set(filePath, { ...diff, fetchedAt: Date.now(), sizeBytes });
        const evictedCache = evictDiffCacheIfNeeded(newDiffCache);
        newDirectories.set(directory, { ...dirState, diffCache: evictedCache });
        set({ directories: evictGlobalDiffCachesIfNeeded(newDirectories) });
      },

      clearDiffCache: (directory, filePaths) => {
        bumpDiffFetchGeneration(directory);
        startRequest(directory, 'diff');
        const newDirectories = new Map(get().directories);
        const dirState = newDirectories.get(directory);
        if (!dirState || dirState.diffCache.size === 0) return;

        const nextDiffCache = new Map(dirState.diffCache);
        if (filePaths) {
          for (const filePath of filePaths) {
            nextDiffCache.delete(filePath);
          }
        } else {
          nextDiffCache.clear();
        }
        if (nextDiffCache.size === dirState.diffCache.size) return;

        newDirectories.set(directory, { ...dirState, diffCache: nextDiffCache });
        set({ directories: newDirectories });
      },

      fetchAllDiffs: async (directory, git) => {
        const dirState = get().directories.get(directory);
        if (!dirState?.status?.files || dirState.status.files.length === 0) return;

        const limitedFilesToFetch = dirState.status.files
          .map((file) => file.path)
          .slice(0, DIFF_PREFETCH_MAX_FILES);
        await get().prefetchDiffs(directory, git, limitedFilesToFetch, { maxFiles: DIFF_PREFETCH_MAX_FILES });
      },

      beginDiffRead: (directory, filePath) => beginDiffRead(runtimeDirectoryKey(getRuntimeKey(), directory), filePath),

      prefetchDiffs: async (directory, git, filePaths, options = {}) => {
        const dirState = get().directories.get(directory);
        if (!dirState?.status?.files || dirState.status.files.length === 0 || filePaths.length === 0) return;
        if (!git.getGitFileDiff || dirState.linesOwed) return;

        const { maxFiles = DIFF_PREFETCH_FOCUS_MAX_FILES } = options;
        const availablePaths = new Set(dirState.status.files.map((file) => file.path));
        const previousPaths = new Map(dirState.status.files.flatMap((file) => (file.previousPath ? [[file.path, file.previousPath] as const] : [])));
        const diffStats = dirState.status.diffStats;
        const inFlight = getInFlightDiffs(directory);

        const dedupedPaths: string[] = [];
        const seen = new Set<string>();
        for (const filePath of filePaths) {
          if (!filePath || seen.has(filePath)) {
            continue;
          }
          seen.add(filePath);
          if (!availablePaths.has(filePath)) {
            continue;
          }
          if (dirState.diffCache.has(filePath)) {
            continue;
          }
          if (inFlight.has(filePath)) {
            continue;
          }
          const stagedStats = diffStats?.staged?.[filePath];
          const workingStats = diffStats?.working?.[filePath];
          const changedLineCount =
            (stagedStats?.insertions ?? 0) + (stagedStats?.deletions ?? 0)
            + (workingStats?.insertions ?? 0) + (workingStats?.deletions ?? 0);
          if (changedLineCount > DIFF_PREFETCH_LARGE_FILE_THRESHOLD) {
            continue;
          }
          dedupedPaths.push(filePath);
        }

        const limitedFilePaths = dedupedPaths.slice(0, Math.max(1, maxFiles));
        if (limitedFilePaths.length === 0 || inFlight.size >= DIFF_PREFETCH_CONCURRENCY) return;

        const generation = getDiffFetchGeneration(directory);

        if (typeof document !== 'undefined' && document.hidden) {
          return;
        }

        const token = startRequest(directory, 'diff');

        let nextIndex = 0;
        const results: Array<{ path: string; diff: CachedGitDiff }> = [];

        const takeNext = () => {
          const current = nextIndex;
          nextIndex += 1;
          return current < limitedFilePaths.length ? limitedFilePaths[current] : null;
        };

        const fetchWithTimeout = async (filePath: string) => {
          inFlight.add(filePath);
          const fetchPromise = (async () => {
            try {
              return await git.getGitFileDiff!(directory, { path: filePath, previousPath: previousPaths.get(filePath) });
            } finally {
              inFlight.delete(filePath);
            }
          })();
          let timeout: ReturnType<typeof setTimeout> | undefined;
          const timeoutPromise = new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error(`Timed out after ${DIFF_PREFETCH_TIMEOUT_MS}ms`)), DIFF_PREFETCH_TIMEOUT_MS);
          });
          try {
            const response = await Promise.race([fetchPromise, timeoutPromise]);
            return {
              path: filePath,
              diff: { original: response.original ?? '', modified: response.modified ?? '', isBinary: response.isBinary, submodule: response.submodule },
            };
          } finally {
            clearTimeout(timeout);
          }
        };

        const worker = async () => {
          for (;;) {
            if (generation !== getDiffFetchGeneration(directory) || !isRequestCurrent(token, directory)
              || inFlight.size >= DIFF_PREFETCH_CONCURRENCY) {
              return;
            }
            const next = takeNext();
            if (!next) return;
            if (inFlight.has(next)) continue;
            try {
              results.push(await fetchWithTimeout(next));
            } catch {
              // Ignore individual failures/timeouts during prefetch.
            }
          }
        };

        const workerCount = Math.min(DIFF_PREFETCH_CONCURRENCY, limitedFilePaths.length);
        await Promise.allSettled(Array.from({ length: workerCount }, () => worker()));

        if (generation !== getDiffFetchGeneration(directory) || !isRequestCurrent(token, directory)) {
          return;
        }

        const newDirectories = new Map(get().directories);
        const currentDirState = newDirectories.get(directory);
        if (!currentDirState) return;

        const newDiffCache = new Map(currentDirState.diffCache);
        const now = Date.now();

        results.forEach((result) => {
          newDiffCache.set(result.path, {
            ...result.diff,
            fetchedAt: now,
            sizeBytes: diffEntrySize(result.diff),
          });
        });

        const evictedCache = evictDiffCacheIfNeeded(newDiffCache);
        newDirectories.set(directory, { ...currentDirState, diffCache: evictedCache });
        set({ directories: evictGlobalDiffCachesIfNeeded(newDirectories) });
      },

      setLogMaxCount: (directory, maxCount) => {
        const newDirectories = new Map(get().directories);
        const dirState = newDirectories.get(directory) ?? createEmptyDirectoryState();
        newDirectories.set(directory, { ...dirState, logMaxCount: maxCount });
        set({ directories: newDirectories });
      },

      ensureNestedRepos: async (root, options = {}) => {
        if (!root) return;
        const { force = false } = options;
        const runtimeKey = getRuntimeKey();
        const runtimeGeneration = gitRuntimeGeneration;
        const key = runtimeDirectoryKey(runtimeKey, root);
        const current = get().nestedReposByRoot.get(root);
        if (!force && (current !== undefined || inFlightNestedRepoDiscovery.has(key))) {
          return;
        }

        const existing = inFlightNestedRepoDiscovery.get(key);
        if (existing) {
          await existing;
          return;
        }

        const discovery = (async () => {
          let listing: GitDirectoriesListing | null = null;
          let unsupported = false;
          try {
            listing = await listGitDirectories(root);
          } catch (error) {
            if (error instanceof GitDirectoriesUnsupportedError) {
              unsupported = true;
            } else {
              console.error('Failed to discover nested git repositories:', error);
            }
          }

          if (runtimeKey !== getRuntimeKey() || runtimeGeneration !== gitRuntimeGeneration) return;

          const previous = get().nestedReposByRoot.get(root);
          const nextValue: NestedRepoDiscoveryEntry = unsupported
            ? (previous ?? 'unsupported')
            : (listing ?? previous ?? null);
          const next = new Map(get().nestedReposByRoot);
          next.set(root, nextValue);
          set({ nestedReposByRoot: next });
        })();

        inFlightNestedRepoDiscovery.set(key, discovery);
        try {
          await discovery;
        } finally {
          if (inFlightNestedRepoDiscovery.get(key) === discovery) {
            inFlightNestedRepoDiscovery.delete(key);
          }
        }
      },

      selectNestedRepo: (root, repository, options = {}) => {
        if (!root || !repository) return;
        const { persist = true } = options;
        const next = new Map(get().nestedRepoSelection);
        const nextAuto = new Set(get().autoNestedRepoSelections);
        if (repository === root) {
          next.delete(root);
          nextAuto.delete(root);
        } else {
          next.set(root, repository);
          if (persist) nextAuto.delete(root);
          else nextAuto.add(root);
        }
        set({ nestedRepoSelection: next, autoNestedRepoSelections: nextAuto });
        if (persist) writeCachedNestedRepoSelection(getRuntimeKey(), Object.fromEntries([...next].filter(([key]) => !nextAuto.has(key))));
      },

      clearNestedRepoSelection: (root) => {
        if (!root) return;
        const cleared = get().nestedRepoSelection.get(root);
        if (cleared === undefined) return;
        const next = new Map(get().nestedRepoSelection);
        next.delete(root);
        const nextAuto = new Set(get().autoNestedRepoSelections);
        nextAuto.delete(root);
        set({ nestedRepoSelection: next, autoNestedRepoSelections: nextAuto });
        const nextStale = new Map(get().staleClearedSelections);
        const forRoot = new Set(nextStale.get(root));
        forRoot.add(cleared);
        nextStale.set(root, forRoot);
        set({ staleClearedSelections: nextStale });
        writeCachedNestedRepoSelection(getRuntimeKey(), Object.fromEntries([...next].filter(([key]) => !nextAuto.has(key))));
      },

      recheckRepository: async (directory, git) => {
        notifyGitStatusInvalidated(directory);
        const newDirectories = new Map(get().directories);
        const dirState = newDirectories.get(directory) ?? createEmptyDirectoryState();
        newDirectories.set(directory, { ...dirState, lastRepoCheckAt: 0 });
        set({ directories: newDirectories });
        await get().fetchStatus(directory, git, { force: true });
        return get().directories.get(directory)?.isGitRepo === true;
      },

      ensureStatus: async (directory, git) => {
        const dirState = get().directories.get(directory);
        const now = Date.now();
        if (dirState?.status && now - dirState.lastStatusFetch < STATUS_STALE_THRESHOLD) {
          return;
        }
        await get().fetchStatus(directory, git, { silent: Boolean(dirState?.status) });
      },

      ensureAll: (directory, git) => {
        const ensureKey = runtimeDirectoryKey(getRuntimeKey(), directory);
        const existing = inFlightEnsureAllByDirectory.get(ensureKey);
        if (existing) return existing;

        const promise = (async () => {
          const dirState = get().directories.get(directory);
          const now = Date.now();
          const needsFullStatus = !dirState?.status || dirState.status.diffStats === undefined;

          if (needsFullStatus || now - (dirState?.lastStatusFetch ?? 0) >= STATUS_STALE_THRESHOLD) {
            await get().fetchStatus(directory, git, { silent: Boolean(dirState?.status) });
          }

          const updatedState = get().directories.get(directory);
          if (!updatedState?.isGitRepo) return;

          const fetches: Promise<void>[] = [];

          if (!updatedState.branches || now - updatedState.lastBranchesFetch >= BRANCHES_STALE_THRESHOLD) {
            fetches.push(get().fetchBranches(directory, git));
          }
          if (!updatedState.log || now - updatedState.lastLogFetch >= LOG_STALE_THRESHOLD) {
            fetches.push(get().fetchLog(directory, git));
          }
          if (!updatedState.identity || now - updatedState.lastIdentityFetch >= IDENTITY_STALE_THRESHOLD) {
            fetches.push(get().fetchIdentity(directory, git));
          }

          if (fetches.length > 0) await Promise.all(fetches);
        })();

        inFlightEnsureAllByDirectory.set(ensureKey, promise);
        promise.finally(() => {
          if (inFlightEnsureAllByDirectory.get(ensureKey) === promise) {
            inFlightEnsureAllByDirectory.delete(ensureKey);
          }
        });

        return promise;
      },

      refresh: async (git, options = {}) => {
        const { activeDirectory } = get();
        if (!activeDirectory) return;
        await get().fetchAll(activeDirectory, git, options);
      },
    }),
    { name: 'git-store' }
  )
);

export const useGitStatus = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return null;
    return state.directories.get(directory)?.status ?? null;
  });
};

export const useGitBranches = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return null;
    return state.directories.get(directory)?.branches ?? null;
  });
};

export const useGitLog = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return null;
    return state.directories.get(directory)?.log ?? null;
  });
};

export const useGitIdentity = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return null;
    return state.directories.get(directory)?.identity ?? null;
  });
};

export const useGitRepoUnreadable = (directory: string | null) => {
  return useGitStore((state) => (directory ? state.directories.get(directory)?.repoUnreadable ?? null : null));
};

export const useIsGitRepo = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return null;
    return state.directories.get(directory)?.isGitRepo ?? null;
  });
};

const isUnbornRepository = (state: DirectoryGitState | undefined): boolean =>
  state?.isGitRepo === true && state.status?.unborn === true;

export const useIsUnbornGitRepo = (directory: string | null) => {
  return useGitStore((state) => (directory ? isUnbornRepository(state.directories.get(directory)) : false));
};

export const useEffectiveGitDirectory = (root: string | null) => {
  return useGitStore((state) => {
    if (!root) return null;
    return state.nestedRepoSelection.get(root) ?? root;
  });
};

export const useNestedRepos = (root: string | null) => {
  return useGitStore((state) => (root ? selectNestedRepos(state, root) : undefined));
};

export const useNestedRepoSelection = (root: string | null) => {
  return useGitStore((state) => {
    if (!root) return null;
    return state.nestedRepoSelection.get(root) ?? null;
  });
};

export const useAutoNestedRepoSelection = (root: string | null) => {
  return useGitStore((state) => (root ? state.autoNestedRepoSelections.has(root) : false));
};

export const useAutoNestedRepoExclusions = (root: string | null) =>
  useGitStore(useShallow((state) => root ? selectAutoNestedRepoExclusions(state, root) : null));

export const useGitBranchLabel = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return null;
    return state.directories.get(directory)?.status?.current?.trim() ?? null;
  });
};

const allBranchesCacheRef = { current: new Map<string, string | null>() };
const EMPTY_BRANCHES = new Map<string, string | null>();

export const useGitAllBranches = (enabled = true) => {
  const heldRef = React.useRef(EMPTY_BRANCHES);
  return useGitStore((state) => {
    if (!enabled) return heldRef.current;
    const prev = allBranchesCacheRef.current;
    let same = prev.size === state.directories.size;
    if (same) {
      for (const [dir, dirState] of state.directories) {
        if (prev.get(dir) !== (dirState.status?.current ?? null)) { same = false; break; }
      }
    }
    if (same) {
      heldRef.current = prev;
      return prev;
    }
    const result = new Map<string, string | null>();
    for (const [dir, dirState] of state.directories) {
      result.set(dir, dirState.status?.current ?? null);
    }
    allBranchesCacheRef.current = result;
    heldRef.current = result;
    return result;
  });
};

export const useGitRepoStatusMap = (directories: string[], enabled = true) => {
  const cacheRef = React.useRef<Map<string, { isGitRepo: boolean | null; branch: string | null }>>(new Map());
  return useGitStore((state) => {
    const prev = cacheRef.current;
    if (!enabled) return prev;
    let same = prev.size === directories.length;
    if (same) {
      for (const dir of directories) {
        const d = state.directories.get(dir);
        const pv = prev.get(dir);
        if (!pv || (d?.isGitRepo ?? null) !== pv.isGitRepo || (d?.status?.current ?? null) !== pv.branch) { same = false; break; }
      }
    }
    if (same) return prev;
    const result = new Map<string, { isGitRepo: boolean | null; branch: string | null }>();
    for (const dir of directories) {
      const d = state.directories.get(dir);
      result.set(dir, { isGitRepo: d?.isGitRepo ?? null, branch: d?.status?.current ?? null });
    }
    cacheRef.current = result;
    return result;
  });
};

export const useGitLoadingStatus = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return false;
    return state.directories.get(directory)?.isLoadingStatus ?? false;
  });
};

export const useGitBranchesFetchedAt = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return 0;
    return state.directories.get(directory)?.lastBranchesFetch ?? 0;
  });
};

export const useGitLoadingBranches = (directory: string | null) => {
  return useGitStore((state) => {
    if (!directory) return false;
    return state.directories.get(directory)?.isLoadingBranches ?? false;
  });
};
