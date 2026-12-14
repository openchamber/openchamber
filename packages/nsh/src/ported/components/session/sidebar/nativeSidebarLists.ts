import { computed, effect, signal, untracked, type Accessor } from "nsh";
import { useSyncExternalStore } from "react";

import { z } from "zod";

import type { Metadata, Session } from "@/lib/opencode/model";
import type { WorktreeMetadata } from "@/types/worktree";
import { isChatDirectoryForHome, type ChatRoots } from "@/lib/chatDirectoryRoots";
import { normalizePath } from "@/lib/pathNormalization";
import { isBtwSession, wasPromotedBtwSession } from "@/lib/sessionBtwMetadata";
import { operatorChildParentId } from "@/lib/sessionOperatorChild";
import { isReviewSession } from "@/lib/sessionReviewMetadata";

export type NativeSessionRow = {
  id: string;
  title: string;
  updated: number;
  busy: boolean;
  parentId?: string | null;
  projectId: string;
  directory: string;
  created: number;
  idle?: number | null;
  viewed?: number | null;
  archived?: number | null;
  agent?: string | null;
  cost: number;
  metadata?: string | null;
};

export type NativeDirectorySessions = { directory: string; items: readonly NativeSessionRow[] };
export type NativeWorktreeRow = { path: string; branch: string; title?: string | null };
export type NativeDirectoryGit = { directory: string; branch: string; worktrees: readonly NativeWorktreeRow[] };
export type NativeHome = { home: string; roots: ChatRoots } | null;

export type NativeSidebarSource = {
  sessions: Accessor<{ entries: readonly NativeDirectorySessions[] }>;
  seed?: (loaded: ReadonlySet<string>) => readonly Session[];
  git?: Accessor<{ entries: readonly NativeDirectoryGit[] }>;
  home?: Accessor<NativeHome>;
  partitionWorktrees?: (
    projects: ReadonlyArray<{ path: string }>,
    topology: ReadonlyMap<string, WorktreeMetadata[]>,
  ) => Map<string, WorktreeMetadata[]>;
};

export type NativeSidebarLists = {
  loadedDirectories: ReadonlySet<string>;
  sessions: readonly Session[];
  worktreesByProject: ReadonlyMap<string, WorktreeMetadata[]>;
  branches: ReadonlyMap<string, string | null>;
};

const EMPTY_LISTS: NativeSidebarLists = {
  loadedDirectories: new Set(),
  sessions: [],
  worktreesByProject: new Map(),
  branches: new Map(),
};

const bound = signal<NativeSidebarSource | null>(null);

export function bindNativeSidebarLists(source: NativeSidebarSource): () => void {
  bound.set(source);
  return () => {
    if (untracked(bound) === source) bound.set(null);
  };
}

const metadataSchema = z.record(z.string(), z.json());
const metadataOf = (raw: string | null | undefined): Metadata | undefined => {
  if (!raw) return undefined;
  try {
    const parsed = metadataSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

export function sessionOfNativeRow(row: NativeSessionRow, directory: string): Session {
  const time: Session["time"] = { created: row.created, updated: row.updated };
  if (row.idle != null) time.idle = row.idle;
  if (row.viewed != null) time.viewed = row.viewed;
  if (row.archived != null) time.archived = row.archived;
  const session: Session = {
    id: row.id,
    projectID: row.projectId,
    directory: row.directory || directory,
    title: row.title,
    cost: row.cost,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time,
  };
  if (row.agent) session.agent = row.agent;
  const metadata = metadataOf(row.metadata);
  const parentId = row.parentId ?? operatorChildParentId(metadata);
  if (parentId) session.parentID = parentId;
  if (metadata) session.metadata = metadata;
  return session;
}

const activeSessionsOf = (entries: readonly NativeDirectorySessions[]): Session[] => {
  const seen = new Set<string>();
  const sessions: Session[] = [];
  for (const entry of entries) {
    for (const row of entry.items) {
      if (row.archived != null || seen.has(row.id)) continue;
      seen.add(row.id);
      sessions.push(sessionOfNativeRow(row, entry.directory));
    }
  }
  return sessions;
};

const worktreesOf = (entries: readonly NativeDirectoryGit[]): Map<string, WorktreeMetadata[]> => {
  const byProject = new Map<string, WorktreeMetadata[]>();
  for (const entry of entries) {
    const projectDirectory = normalizePath(entry.directory);
    if (!projectDirectory) continue;
    const worktrees = entry.worktrees.flatMap((worktree): WorktreeMetadata[] => {
      const path = normalizePath(worktree.path);
      if (!path || path === projectDirectory) return [];
      const branch = worktree.branch.replace(/^refs\/heads\//, "").trim();
      const name = path.split("/").filter(Boolean).pop() ?? path;
      const metadata: WorktreeMetadata = { path, projectDirectory, branch, name, label: branch || name };
      const title = worktree.title?.trim();
      if (title) metadata.title = title;
      return [metadata];
    });
    byProject.set(projectDirectory, worktrees);
  }
  return byProject;
};

const branchesOf = (entries: readonly NativeDirectoryGit[]): Map<string, string | null> => new Map(
  entries.flatMap((entry) => {
    const directory = normalizePath(entry.directory);
    return directory ? [[directory, entry.branch || null] as const] : [];
  }),
);

const lists = computed<NativeSidebarLists>(() => {
  const source = bound();
  if (!source) return EMPTY_LISTS;
  const entries = source.sessions().entries;
  const git = source.git?.().entries ?? [];
  // The runtime-scoped snapshot supplies rows, never proof a directory loaded.
  // An authoritative empty directory must also replace its cached rows.
  const loadedDirectories = new Set(entries.flatMap((entry) => normalizePath(entry.directory) ?? []));
  const sessions = activeSessionsOf(entries);
  const ids = new Set(sessions.map((session) => session.id));
  for (const session of source.seed?.(loadedDirectories) ?? []) {
    const directory = normalizePath(session.directory);
    if (!directory || loadedDirectories.has(directory) || ids.has(session.id) || session.time.archived != null) continue;
    sessions.push(session);
    ids.add(session.id);
  }
  return {
    loadedDirectories,
    sessions,
    worktreesByProject: worktreesOf(git),
    branches: branchesOf(git),
  };
});

export function isNativeChatDirectory(directory: string | null | undefined): boolean {
  const home = bound()?.home?.() ?? null;
  return isChatDirectoryForHome(directory, home?.home, home?.roots);
}

export const isNativeSubagentSession = (session: Session): boolean => Boolean(
  session.parentID && !isReviewSession(session) && !isBtwSession(session) && !wasPromotedBtwSession(session),
);

export const nativeNestingParentId = (session: Session): string | null => session.parentID ?? null;

const finiteTime = (value: number | undefined): number => (value !== undefined && Number.isFinite(value) ? value : 0);

export const nativeActivityTime = (session: Session): number => (
  finiteTime(session.time?.idle) || finiteTime(session.time?.updated) || finiteTime(session.time?.created)
);

const byId = (left: Session, right: Session): number => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

export function orderNativeSessions(
  sessions: readonly Session[],
  rankById: ReadonlyMap<string, number>,
  isPinned: (session: Session) => boolean = () => false,
): Session[] {
  const pinnedIds = new Set(sessions.flatMap((session) => (isPinned(session) ? [session.id] : [])));
  const sessionIds = new Set(sessions.map((session) => session.id));
  const roots: Session[] = [];
  const childrenByParent = new Map<string, Session[]>();
  for (const session of sessions) {
    const parentId = nativeNestingParentId(session);
    if (!parentId || !sessionIds.has(parentId)) {
      roots.push(session);
      continue;
    }
    const siblings = childrenByParent.get(parentId);
    if (siblings) siblings.push(session);
    else childrenByParent.set(parentId, [session]);
  }
  const compare = (left: Session, right: Session): number => {
    const leftPinned = pinnedIds.has(left.id);
    if (leftPinned !== pinnedIds.has(right.id)) return leftPinned ? -1 : 1;
    const leftFallback = nativeActivityTime(left);
    const rightFallback = nativeActivityTime(right);
    if (nativeNestingParentId(left) === nativeNestingParentId(right)) {
      const rankDelta = (rankById.get(right.id) ?? rightFallback) - (rankById.get(left.id) ?? leftFallback);
      if (rankDelta !== 0) return rankDelta;
    }
    const baselineDelta = rightFallback - leftFallback;
    if (baselineDelta !== 0) return baselineDelta;
    const createdDelta = finiteTime(right.time?.created) - finiteTime(left.time?.created);
    return createdDelta !== 0 ? createdDelta : byId(left, right);
  };
  roots.sort(compare);
  for (const siblings of childrenByParent.values()) siblings.sort(compare);
  const ordered: Session[] = [];
  const visited = new Set<string>();
  const append = (session: Session): void => {
    if (visited.has(session.id)) return;
    visited.add(session.id);
    ordered.push(session);
    for (const child of childrenByParent.get(session.id) ?? []) append(child);
  };
  roots.forEach(append);
  sessions.filter((session) => !visited.has(session.id)).sort(compare).forEach(append);
  return ordered;
}

// One watcher for the module's lifetime, created at load with no owner. A watcher created inside
// subscribe belonged to whatever render pass subscribed; the hook bridge disposes that pass on the
// next rerender and does not subscribe again (the subscribe function is the same), so the lists
// stopped updating after the first change.
const listeners = new Set<() => void>();
effect(() => {
  lists();
  untracked(() => { for (const notify of [...listeners]) notify(); });
});
const subscribeLists = (notify: () => void): (() => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

const readLists = (): NativeSidebarLists => untracked(lists);

/** The lists as an NSH accessor, tracked where it is read: for NSH code, which needs no hook bridge. */
export const nativeSidebarLists = (): NativeSidebarLists => lists();

export function nativeSidebarProjectWorktrees(
  projects: ReadonlyArray<{ path: string }>,
  sharedWorktrees: Map<string, WorktreeMetadata[]>,
): Map<string, WorktreeMetadata[]> | undefined {
  return bound()?.partitionWorktrees?.(projects, new Map([...lists().worktreesByProject, ...sharedWorktrees]));
}

const subscribeNothing = (): (() => void) => () => {};
const readNothing = (): NativeSidebarLists => EMPTY_LISTS;

export function useNativeSidebarLists(enabled = true): NativeSidebarLists {
  return useSyncExternalStore(enabled ? subscribeLists : subscribeNothing, enabled ? readLists : readNothing);
}
