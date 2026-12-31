import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useNestedGitDirectory } from '@/hooks/useNestedGitDirectory';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { discoversNestedRepos } from '@/lib/nestedRepositories';
import { normalizePath } from '@/lib/pathNormalization';
import {
  deriveProjectRepositories,
  listRepositoryDirectories,
  NO_PROJECT_REPOSITORIES,
  splitHintedReads,
  SWEEP_LIMIT_MS,
  sweepPauseAfter,
  wantsFullStatus,
  type ProjectRepositories,
} from '@/lib/projectRepositories';
import { sessionEvents } from '@/lib/sessionEvents';
import { afterDelay } from '@/lib/timing/afterDelay';
import { selectNestedReposCompleteness } from '@/stores/nestedRepoDiscovery';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGitStore } from '@/stores/useGitStore';

const NO_DIRECTORIES: ReadonlySet<string> = new Set();
const READS_OF_A_SUPERSEDED_STATUS = 3;

type FailedReads = { scope: string; directories: ReadonlySet<string> };

type ReadTurn = { since: number; done: Promise<void> };

type ScopePace = {
  holders: number;
  owed: Set<string>;
  readers: Set<() => void>;
  stopDeadline: (() => void) | null;
  endedAt: number;
  endedTick: number;
  sweepMs: number;
};

type ReadLedger = {
  scope: string;
  asked: Set<string>;
  running: Map<string, ReadTurn>;
  owed: Set<string>;
  refreshOwed: boolean;
  active: string | null;
};

type NestedGitDirectory = ReturnType<typeof useNestedGitDirectory>;

export type ProjectRepositoriesOwner = ProjectRepositories & NestedGitDirectory & {
  activate: (directory: string) => void;
  refresh: (directory?: string) => void;
  retryDiscovery: () => void;
};

const shownScopes = new Map<string, number>();
const shownScopeWatchers = new Set<() => void>();

const watchShownScopes = (watcher: () => void) => {
  shownScopeWatchers.add(watcher);
  return () => {
    shownScopeWatchers.delete(watcher);
  };
};

const showScope = (scope: string) => {
  const change = (by: number) => {
    const holders = (shownScopes.get(scope) ?? 0) + by;
    if (holders > 0) shownScopes.set(scope, holders);
    else shownScopes.delete(scope);
    for (const watcher of [...shownScopeWatchers]) watcher();
  };
  change(1);
  return () => change(-1);
};

const paces = new Map<string, ScopePace>();

const paceOf = (scope: string): ScopePace => {
  const pace = paces.get(scope) ?? { holders: 0, owed: new Set(), readers: new Set(), stopDeadline: null, endedAt: 0, endedTick: 0, sweepMs: 0 };
  paces.set(scope, pace);
  return pace;
};

const oweQueuedReads = (ledger: ReadLedger) => {
  for (const directory of ledger.owed) paces.get(ledger.scope)?.owed.add(directory);
  ledger.owed.clear();
};

const newLedger = (scope: string): ReadLedger => (
  { scope, asked: new Set(), running: new Map(), owed: new Set(), refreshOwed: false, active: null }
);

const failedWith = (failed: FailedReads, scope: string, directory: string): FailedReads => (
  failed.scope === scope ? { scope, directories: new Set([...failed.directories, directory]) } : failed
);

const failedAmong = (failed: FailedReads, scope: string, keeps: (directory: string) => boolean): FailedReads => {
  if (failed.scope !== scope) return { scope, directories: NO_DIRECTORIES };
  const kept = [...failed.directories].filter(keeps);
  return kept.length === failed.directories.size ? failed : { scope, directories: new Set(kept) };
};

const hasNoAnswer = (directory: string): boolean => {
  const answer = useGitStore.getState().directories.get(directory);
  return !answer?.status && answer?.isGitRepo !== false && !answer?.repoUnreadable;
};

const isAnswerOutdated = (directory: string): boolean => {
  const answer = useGitStore.getState().directories.get(directory);
  return Boolean(answer?.status) && answer?.lastStatusFetch === 0;
};

export const useProjectRepositories = (
  root: string | null,
  options: { visible?: boolean; background?: boolean } = {},
): ProjectRepositoriesOwner => {
  const { visible = true, background = false } = options;
  const { git } = useRuntimeAPIs();
  const homeDirectory = useDirectoryStore((state) => state.homeDirectory);
  const searchesNested = root ? discoversNestedRepos(root, homeDirectory) : false;
  const nested = useNestedGitDirectory(root, { enabled: visible, recheckOnOpen: !background });
  const { rootIsGitRepo, gitDirectory, nestedRepos } = nested;
  const discoveryListed = Array.isArray(nestedRepos);
  const bootstrapPending = useWorktreeBootstrapPending(root);

  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const scope = `${runtimeKey}\0${root ?? ''}`;
  const yields = React.useSyncExternalStore(watchShownScopes, () => background && shownScopes.has(scope));
  const reading = visible && !bootstrapPending && !yields;
  React.useEffect(() => (reading && !background ? showScope(scope) : undefined), [background, reading, scope]);
  const completeness = useGitStore((state) => (root ? selectNestedReposCompleteness(state, root) : null));
  const { fetchStatus, ensureNestedRepos, selectNestedRepo } = useGitStore(useShallow((state) => ({
    fetchStatus: state.fetchStatus,
    ensureNestedRepos: state.ensureNestedRepos,
    selectNestedRepo: state.selectNestedRepo,
  })));

  const activeDirectory = gitDirectory && (gitDirectory !== root || rootIsGitRepo === true) ? gitDirectory : null;
  const listedKey = root ? listRepositoryDirectories({ root, rootIsGitRepo, nestedRepos, activeDirectory }).filter((directory) => directory !== root).join('\0') : '';
  const directories = React.useMemo(() => (root ? [root, ...(listedKey ? listedKey.split('\0') : [])] : []), [listedKey, root]);

  const repositoryFlags = useGitStore(useShallow((state) => directories.map((directory) => state.directories.get(directory)?.isGitRepo ?? null)));
  const unreadableMessages = useGitStore(useShallow((state) => directories.map((directory) => state.directories.get(directory)?.repoUnreadable ?? null)));
  const statuses = useGitStore(useShallow((state) => directories.map((directory) => state.directories.get(directory)?.status ?? null)));

  const [failed, setFailed] = React.useState<FailedReads>({ scope, directories: NO_DIRECTORIES });
  const failedReads = failed.scope === scope ? failed.directories : NO_DIRECTORIES;
  const ledgerRef = React.useRef<ReadLedger>(newLedger(scope));

  React.useEffect(() => {
    const pace = paceOf(scope);
    pace.holders += 1;
    return () => {
      oweQueuedReads(ledgerRef.current);
      pace.holders -= 1;
      if (pace.holders > 0) return;
      pace.stopDeadline?.();
      paces.delete(scope);
    };
  }, [scope]);

  const read = React.useCallback((directory: string, force: boolean, pastRunningRead = false): Promise<void> => {
    const ledger = ledgerRef.current;
    if (!root || ledger.scope !== scope) return Promise.resolve();
    if (!reading) {
      ledger.refreshOwed = true;
      return Promise.resolve();
    }
    ledger.asked.add(directory);
    const running = ledger.running.get(directory);
    if (running && !pastRunningRead) {
      ledger.owed.add(directory);
      return performance.now() - running.since < SWEEP_LIMIT_MS ? running.done : Promise.resolve();
    }
    const turn: ReadTurn = { since: performance.now(), done: Promise.resolve() };
    const hasTurn = () => ledger.running.get(directory) === turn;
    const ask = (forced: boolean, light: boolean) => fetchStatus(
      directory,
      git,
      light ? { silent: true, throwOnError: true, force: forced, mode: 'light' } : { silent: true, throwOnError: true, force: forced },
    ).then(() => true, () => false);
    ledger.running.set(directory, turn);
    ledger.owed.delete(directory);
    setFailed((current) => failedAmong(current, scope, (entry) => entry !== directory));
    turn.done = (async () => {
      try {
        let forced = force;
        do {
          if (forced) paces.get(scope)?.owed.delete(directory);
          const before = useGitStore.getState();
          const light = !wantsFullStatus(directory, {
            root,
            activeDirectory: before.nestedRepoSelection.get(root) ?? root,
            status: before.directories.get(directory)?.status ?? null,
          });
          let returned = await ask(forced, light);
          for (let reads = 1; returned && hasTurn() && (hasNoAnswer(directory) || isAnswerOutdated(directory)) && reads < READS_OF_A_SUPERSEDED_STATUS; reads += 1) {
            returned = await ask(false, light);
          }
          if (light && hasTurn() && (useGitStore.getState().directories.get(directory)?.status?.files.length ?? 0) > 0) {
            await ask(false, false);
          }
          forced = true;
          turn.since = performance.now();
        } while (hasTurn() && ledger.owed.delete(directory));
      } finally {
        if (hasTurn()) {
          ledger.running.delete(directory);
          if (hasNoAnswer(directory)) setFailed((latest) => failedWith(latest, scope, directory));
        }
      }
    })();
    return turn.done;
  }, [fetchStatus, git, reading, root, scope]);

  React.useEffect(() => {
    if (ledgerRef.current.scope !== scope) ledgerRef.current = newLedger(scope);
    const ledger = ledgerRef.current;
    for (const directory of [...ledger.asked]) {
      if (directories.includes(directory)) continue;
      ledger.asked.delete(directory);
      ledger.owed.delete(directory);
    }
    const { owed } = paceOf(scope);
    if (discoveryListed) {
      for (const directory of owed) if (!directories.includes(directory)) owed.delete(directory);
    }
    setFailed((current) => failedAmong(current, scope, (directory) => directories.includes(directory)));
    if (!reading) {
      oweQueuedReads(ledger);
      if (yields) {
        ledger.active = activeDirectory;
        ledger.refreshOwed = false;
      } else {
        ledger.refreshOwed ||= ledger.asked.size > 0;
      }
      return;
    }
    const refresh = ledger.refreshOwed;
    ledger.refreshOwed = false;
    const activated = ledger.active !== null && ledger.active !== activeDirectory ? activeDirectory : null;
    ledger.active = activeDirectory;
    for (const directory of directories) {
      const asked = ledger.asked.has(directory);
      if (!asked && background && directory !== activated && owed.has(directory)) continue;
      if (!asked || refresh || directory === activated) read(directory, asked || directory === activated || owed.has(directory), refresh);
    }
  }, [activeDirectory, background, directories, discoveryListed, read, reading, scope, yields]);

  React.useEffect(() => {
    if (!root || !reading) return;
    const pace = paceOf(scope);
    let stopPause = () => {};
    const sweepWhenDue = () => {
      stopPause();
      const due = directories.filter((directory) => pace.owed.has(directory));
      if (pace.stopDeadline || due.length === 0) return;
      const startedAt = performance.now();
      const paused = Math.max(startedAt - pace.endedTick, Date.now() - pace.endedAt);
      const wait = sweepPauseAfter(pace.sweepMs, background) - paused;
      if (wait > 0) {
        stopPause = afterDelay(wait, sweepWhenDue);
        return;
      }
      const reads = due.map((directory) => read(directory, true));
      for (const directory of due) pace.owed.delete(directory);
      const end = () => {
        if (pace.stopDeadline !== stopDeadline) return;
        stopDeadline();
        pace.stopDeadline = null;
        pace.endedAt = Date.now();
        pace.endedTick = performance.now();
        pace.sweepMs = pace.endedTick - startedAt;
        for (const wake of pace.readers) wake();
      };
      const stopDeadline = afterDelay(SWEEP_LIMIT_MS, end);
      pace.stopDeadline = stopDeadline;
      void Promise.all(reads).then(end);
    };
    pace.readers.add(sweepWhenDue);
    sweepWhenDue();
    const stopHints = sessionEvents.onGitRefreshHint((hint) => {
      const hinted = normalizePath(hint.directory);
      const { atOnce, sweep } = splitHintedReads({ root, activeDirectory, directories, hint });
      for (const directory of atOnce) read(directory, directory !== hinted);
      for (const directory of sweep) pace.owed.add(directory);
      sweepWhenDue();
    });
    return () => {
      stopHints();
      stopPause();
      pace.readers.delete(sweepWhenDue);
    };
  }, [activeDirectory, background, directories, read, reading, root, scope]);

  const sharedRef = React.useRef<{ scope: string; model: ProjectRepositories }>({ scope, model: NO_PROJECT_REPOSITORIES });
  const model = React.useMemo(() => {
    if (!root) return NO_PROJECT_REPOSITORIES;
    const derived = deriveProjectRepositories({
      root, rootIsGitRepo, nestedRepos, completeness, searchesNested, activeDirectory, failedReads,
      previous: sharedRef.current.scope === scope ? sharedRef.current.model : undefined,
      stateOf: (directory) => {
        const index = directories.indexOf(directory);
        if (index < 0) return undefined;
        return { isGitRepo: repositoryFlags[index] ?? null, repoUnreadable: unreadableMessages[index] ?? null, status: statuses[index] ?? null };
      },
    });
    sharedRef.current = { scope, model: derived };
    return derived;
  }, [activeDirectory, completeness, directories, failedReads, nestedRepos, repositoryFlags, root, rootIsGitRepo, scope, searchesNested, statuses, unreadableMessages]);

  const activate = React.useCallback((directory: string) => {
    if (!root || !directories.includes(directory) || (directory === root && rootIsGitRepo !== true)) return;
    const { nestedRepoSelection, autoNestedRepoSelections } = useGitStore.getState();
    const chosen = (nestedRepoSelection.get(root) ?? root) === directory && !autoNestedRepoSelections.has(root);
    if (!chosen) selectNestedRepo(root, directory);
  }, [directories, root, rootIsGitRepo, selectNestedRepo]);

  const refresh = React.useCallback((directory?: string) => {
    for (const listed of directories) {
      if (directory === undefined || listed === directory) read(listed, true, true);
    }
  }, [directories, read]);

  const retryDiscovery = React.useCallback(() => {
    if (!root) return;
    if (rootIsGitRepo === null) read(root, true, true);
    if (searchesNested) void ensureNestedRepos(root, { force: true });
  }, [ensureNestedRepos, read, root, rootIsGitRepo, searchesNested]);

  return { ...model, ...nested, activate, refresh, retryDiscovery };
};
