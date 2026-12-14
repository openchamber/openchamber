import type { ViewRef } from "nsh";
import React from "react";

import type { WorkingFocusRequest } from "@/components/views/git/useUnifiedGitPanel";
import { entryOf } from "@/components/views/git/workingChangeGroups";
import type { WorkingChangesGroup } from "@/components/views/git/workingChangeGroups";
import { sectionEntryKey, workingEntryKey } from "@/components/views/git/workingEntry";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { findFileRepository } from "@/lib/nestedRepositories";
import { findRepoFile, toAbsoluteFilePath } from "@/lib/path-utils";

export type SectionScroller<TNode = ViewRef> = {
  registerSectionRef: (key: string, node: TNode | null) => void;
  scrollTo: (key: string) => void;
  cancel: () => void;
};

type RegisterSectionRef<TNode> = (path: string, node: TNode | null) => void;

const NO_SCROLLER: SectionScroller<unknown> = {
  registerSectionRef: () => {},
  scrollTo: () => {},
  cancel: () => {},
};

const requestedEntry = (
  request: WorkingFocusRequest,
  groups: readonly WorkingChangesGroup[],
  root: string,
  repositories: readonly string[],
) => {
  const stagedFirst = [...groups].sort((first, second) => (
    Number((second.section === "staged") === request.staged) - Number((first.section === "staged") === request.staged)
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
    const folder = group.entries.find((entry) => entry.path.endsWith("/") && inside.startsWith(entry.path));
    if (folder) return { entry: entryOf(group, folder.path), repository };
  }
  return { entry: null, repository };
};

export function useWorkingFocus<TNode = ViewRef>(options: {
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
  lastStatusFetch?: (directory: string) => number;
  sectionScroller?: SectionScroller<TNode>;
}) {
  const { focusRequest, groups, root, repositories, revealGroup, expand, select, show, wantRepository, expire, lastStatusFetch } = options;
  const handledRef = React.useRef<WorkingFocusRequest | null>(null);
  const openRef = React.useRef<{ request: WorkingFocusRequest; readAt: number } | null>(null);
  const wanted = React.useMemo(
    () => (focusRequest ? requestedEntry(focusRequest, groups, root, repositories) : null),
    [focusRequest, groups, repositories, root],
  );
  const awaited = wanted && !wanted.entry ? wanted.repository ?? root : null;
  const readAt = awaited ? lastStatusFetch?.(awaited) ?? 0 : 0;
  const scroller: SectionScroller<TNode> = options.sectionScroller ?? NO_SCROLLER;
  const { registerSectionRef, scrollTo, cancel } = scroller;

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
    const known = new Map<string, RegisterSectionRef<TNode>>();
    return (sectionId: string): RegisterSectionRef<TNode> => {
      const register = known.get(sectionId) ?? ((path: string, node: TNode | null) => registerSectionRef(sectionEntryKey(sectionId, path), node));
      known.set(sectionId, register);
      return register;
    };
  }, [registerSectionRef]);

  return { registerRefIn, focus, revealEntry, cancel };
}
