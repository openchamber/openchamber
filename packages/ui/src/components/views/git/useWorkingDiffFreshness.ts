import React from 'react';
import { findFileRepository } from '@/lib/nestedRepositories';
import { toAbsoluteFilePath } from '@/lib/path-utils';
import { normalizePath } from '@/lib/pathNormalization';
import { repositoriesToReadForHint } from '@/lib/projectRepositories';
import { sessionEvents } from '@/lib/sessionEvents';
import type { useGitStore } from '@/stores/useGitStore';

type Stale = { paths: Map<string, Set<string>>; everything: Set<string> };

type Revisions = {
  everything: ReadonlyMap<string, number>;
  paths: ReadonlyMap<string, ReadonlyMap<string, number>>;
};

const NO_REVISIONS: Revisions = { everything: new Map(), paths: new Map() };

const noStale = (): Stale => ({ paths: new Map(), everything: new Set() });

const staleOf = (root: string, directories: readonly string[], hint: { directory: string; paths?: string[] }): Stale => {
  const stale = noStale();
  const hinted = normalizePath(hint.directory);
  if (!hinted) return stale;
  const paths = hint.paths ?? [];
  if (paths.length === 0) {
    repositoriesToReadForHint(root, directories, hint).forEach((directory) => stale.everything.add(directory));
    return stale;
  }
  for (const path of paths) {
    const file = toAbsoluteFilePath(hinted, path, { preserveWhitespace: true });
    const repository = findFileRepository(file, directories);
    if (!repository || file.length <= repository.length) continue;
    const inRepository = stale.paths.get(repository) ?? new Set<string>();
    inRepository.add(file.slice(repository.length + 1));
    stale.paths.set(repository, inRepository);
  }
  return stale;
};

const addStale = (held: Stale, more: Stale): void => {
  more.everything.forEach((directory) => held.everything.add(directory));
  more.paths.forEach((paths, directory) => {
    const inRepository = held.paths.get(directory) ?? new Set<string>();
    paths.forEach((path) => inRepository.add(path));
    held.paths.set(directory, inRepository);
  });
};

const revised = (revisions: Revisions, stale: Stale): Revisions => {
  if (stale.everything.size === 0 && stale.paths.size === 0) return revisions;
  const everything = new Map(revisions.everything);
  stale.everything.forEach((directory) => everything.set(directory, (everything.get(directory) ?? 0) + 1));
  const paths = new Map(revisions.paths);
  stale.paths.forEach((changed, directory) => {
    const inRepository = new Map(paths.get(directory));
    changed.forEach((path) => inRepository.set(path, (inRepository.get(path) ?? 0) + 1));
    paths.set(directory, inRepository);
  });
  return { everything, paths };
};

export function useWorkingDiffFreshness(options: {
  visible: boolean;
  root: string | null | undefined;
  directories: readonly string[];
  clearDiffCache: ReturnType<typeof useGitStore.getState>['clearDiffCache'];
}) {
  const { visible, root, directories, clearDiffCache } = options;
  const [revisions, setRevisions] = React.useState<Revisions>(NO_REVISIONS);
  const heldRef = React.useRef<{ root: string | null; stale: Stale }>({ root: null, stale: noStale() });

  React.useEffect(() => {
    if (!root) return;
    if (heldRef.current.root !== root) heldRef.current = { root, stale: noStale() };
    const held = heldRef.current;
    const apply = (stale: Stale) => {
      stale.paths.forEach((paths, directory) => clearDiffCache(directory, [...paths]));
      setRevisions((previous) => revised(previous, stale));
    };
    if (visible && (held.stale.everything.size > 0 || held.stale.paths.size > 0)) {
      apply(held.stale);
      held.stale = noStale();
    }
    return sessionEvents.onGitRefreshHint((hint) => {
      const stale = staleOf(root, directories, hint);
      if (visible) apply(stale);
      else addStale(held.stale, stale);
    });
  }, [clearDiffCache, directories, root, visible]);

  const contentRevisionOf = React.useCallback((repository: string, path: string): number => (
    (revisions.everything.get(repository) ?? 0) + (revisions.paths.get(repository)?.get(path) ?? 0)
  ), [revisions]);

  return { contentRevisionOf };
}
