import React from 'react';
import { findFileRepository } from '@/lib/nestedRepositories';
import { findRepoFile, toAbsoluteFilePath } from '@/lib/path-utils';
import { useGitStore } from '@/stores/useGitStore';
import type { WorkingFocusRequest } from './useUnifiedGitPanel';
import { useScrollToSection } from './useScrollToSection';
import { entryOf, type WorkingChangesGroup } from './workingChangeGroups';
import { sectionEntryKey, workingEntryKey, type WorkingEntry } from './workingEntry';

type RegisterSectionRef = (path: string, node: HTMLElement | null) => void;

const requestedEntry = (
  request: WorkingFocusRequest,
  groups: readonly WorkingChangesGroup[],
  root: string,
  repositories: readonly string[],
) => {
  const stagedFirst = [...groups].sort((first, second) => (
    Number((second.section === 'staged') === request.staged) - Number((first.section === 'staged') === request.staged)
  ));
  const file = toAbsoluteFilePath(root, request.path);
  const repository = findFileRepository(file, repositories);
  const candidates = repository ? stagedFirst.filter((group) => group.repository === repository) : stagedFirst;
  for (const group of candidates) {
    const listed = findRepoFile(repository ? file : request.path, group.repository, group.entries.map((entry) => entry.path));
    if (listed) return { entry: entryOf(group, listed), repository };
  }
  for (const group of repository ? candidates : []) {
    const inside = file.slice(repository ? repository.length + 1 : 0);
    const folder = group.entries.find((entry) => entry.path.endsWith('/') && inside.startsWith(entry.path));
    if (folder) return { entry: entryOf(group, folder.path), repository };
  }
  return { entry: null, repository };
};

export function useWorkingFocus(options: {
  focusRequest: WorkingFocusRequest | null;
  groups: readonly WorkingChangesGroup[];
  root: string;
  repositories: readonly string[];
  revealGroup: (groupId: string) => void;
  expand: (key: string) => void;
  select: (entry: WorkingEntry) => void;
  show: (entry: WorkingEntry) => void;
  wantRepository?: (directory: string) => void;
  expire: () => void;
}) {
  const { focusRequest, groups, root, repositories, revealGroup, expand, select, show, wantRepository, expire } = options;
  const handledRef = React.useRef<WorkingFocusRequest | null>(null);
  const openRef = React.useRef<{ request: WorkingFocusRequest; readAt: number } | null>(null);
  const wanted = React.useMemo(
    () => (focusRequest ? requestedEntry(focusRequest, groups, root, repositories) : null),
    [focusRequest, groups, repositories, root],
  );
  const awaited = wanted && !wanted.entry ? wanted.repository ?? root : null;
  const readAt = useGitStore((state) => (awaited ? state.directories.get(awaited)?.lastStatusFetch ?? 0 : 0));
  const { registerSectionRef, scrollTo, cancel } = useScrollToSection();

  const open = React.useCallback((entry: WorkingEntry) => {
    const group = groups.find((candidate) => candidate.repository === entry.repository && candidate.section === entry.section);
    if (group) revealGroup(group.id);
    expand(workingEntryKey(entry));
  }, [expand, groups, revealGroup]);

  const revealEntry = React.useCallback((entry: WorkingEntry) => {
    open(entry);
    show(entry);
  }, [open, show]);

  const focus = React.useCallback((entry: WorkingEntry) => {
    open(entry);
    select(entry);
    scrollTo(workingEntryKey(entry));
  }, [open, scrollTo, select]);

  React.useEffect(() => {
    if (!focusRequest || !wanted || focusRequest === handledRef.current) return;
    if (wanted.entry) {
      handledRef.current = focusRequest;
      focus(wanted.entry);
      return;
    }
    if (openRef.current?.request !== focusRequest) {
      openRef.current = { request: focusRequest, readAt };
      if (wanted.repository) wantRepository?.(wanted.repository);
      return;
    }
    if (readAt === openRef.current.readAt) return;
    handledRef.current = focusRequest;
    expire();
  }, [expire, focus, focusRequest, readAt, wantRepository, wanted]);

  const registerRefIn = React.useMemo(() => {
    const known = new Map<string, RegisterSectionRef>();
    return (sectionId: string): RegisterSectionRef => {
      const register = known.get(sectionId) ?? ((path, node) => registerSectionRef(sectionEntryKey(sectionId, path), node));
      known.set(sectionId, register);
      return register;
    };
  }, [registerSectionRef]);

  return { registerRefIn, focus, revealEntry, cancel };
}
