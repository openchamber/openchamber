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
  repositoriesToReadForHint,
  wantsFullStatus,
  type ProjectRepositories,
} from '@/lib/projectRepositories';
import { sessionEvents } from '@/lib/sessionEvents';
import { selectNestedReposCompleteness } from '@/stores/nestedRepoDiscovery';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGitStore } from '@/stores/useGitStore';

const NO_DIRECTORIES: ReadonlySet<string> = new Set();
const READS_OF_A_SUPERSEDED_STATUS = 3;

type FailedReads = { scope: string; directories: ReadonlySet<string> };

type ReadLedger = {
  scope: string;
  asked: Set<string>;
  running: Map<string, object>;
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

  const read = React.useCallback((directory: string, force: boolean, pastRunningRead = false) => {
    const ledger = ledgerRef.current;
    if (!root || ledger.scope !== scope) return;
    if (!reading) {
      ledger.refreshOwed = true;
      return;
    }
    ledger.asked.add(directory);
    if (ledger.running.has(directory) && !pastRunningRead) {
      ledger.owed.add(directory);
      return;
    }
    const turn = {};
    const hasTurn = () => ledger.running.get(directory) === turn;
    const ask = (forced: boolean, light: boolean) => fetchStatus(
      directory,
      git,
      light ? { silent: true, throwOnError: true, force: forced, mode: 'light' } : { silent: true, throwOnError: true, force: forced },
    ).then(() => true, () => false);
    ledger.running.set(directory, turn);
    ledger.owed.delete(directory);
    setFailed((current) => failedAmong(current, scope, (entry) => entry !== directory));
    void (async () => {
      try {
        let forced = force;
        do {
          const before = useGitStore.getState();
          const light = !wantsFullStatus(directory, {
            root,
            activeDirectory: before.nestedRepoSelection.get(root) ?? root,
            status: before.directories.get(directory)?.status ?? null,
          });
          let returned = await ask(forced, light);
          for (let reads = 1; returned && hasTurn() && hasNoAnswer(directory) && reads < READS_OF_A_SUPERSEDED_STATUS; reads += 1) {
            returned = await ask(false, light);
          }
          if (light && hasTurn() && (useGitStore.getState().directories.get(directory)?.status?.files.length ?? 0) > 0) {
            await ask(false, false);
          }
          forced = true;
        } while (hasTurn() && ledger.owed.delete(directory));
      } finally {
        if (hasTurn()) {
          ledger.running.delete(directory);
          if (hasNoAnswer(directory)) setFailed((latest) => failedWith(latest, scope, directory));
        }
      }
    })();
  }, [fetchStatus, git, reading, root, scope]);

  React.useEffect(() => {
    if (ledgerRef.current.scope !== scope) ledgerRef.current = newLedger(scope);
    const ledger = ledgerRef.current;
    for (const directory of [...ledger.asked]) {
      if (directories.includes(directory)) continue;
      ledger.asked.delete(directory);
      ledger.owed.delete(directory);
    }
    setFailed((current) => failedAmong(current, scope, (directory) => directories.includes(directory)));
    if (!reading) {
      ledger.owed.clear();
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
      if (!asked || refresh || directory === activated) read(directory, asked || directory === activated, refresh);
    }
  }, [activeDirectory, directories, read, reading, scope, yields]);

  React.useEffect(() => {
    if (!root || !reading) return;
    return sessionEvents.onGitRefreshHint((hint) => {
      const hinted = normalizePath(hint.directory);
      for (const directory of repositoriesToReadForHint(root, directories, hint)) read(directory, directory !== hinted);
    });
  }, [directories, read, reading, root]);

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
