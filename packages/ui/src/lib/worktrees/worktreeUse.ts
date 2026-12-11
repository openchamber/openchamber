import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useBackgroundShellsStore } from '@/sync/background-shells';
import type { ChildStoreManager } from '@/sync/child-store';
import { aggregateLiveSessions } from '@/sync/live-aggregate';
import { hasBackgroundWork, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { isLeadSession } from '@/lib/sessionLead';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { holdChildrenInDirectory } from '@/sync/session-children-window';
import { areChildSessionsWindowed } from '@/stores/childSessionsWindow';
import { archiveSessionsThenRemoveWorktree, WorktreeKeepStoppedError } from '@/lib/worktrees/worktreeRemovalFlow';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

const isInside = (directory: string | null | undefined, root: string): boolean => {
  const normalized = normalizePath(directory ?? null);
  return normalized === root || Boolean(normalized?.startsWith(`${root}/`));
};

export const sessionsInWorktree = (sessions: readonly Session[], path: string): Session[] => {
  const root = normalizePath(path);
  return root ? sessions.filter((session) => isInside(resolveGlobalSessionDirectory(session), root)) : [];
};

export const withSessionsNowInWorktree = (sessionIds: readonly string[], path: string): string[] => [
  ...new Set([...sessionIds, ...sessionsInWorktree(useGlobalSessionsStore.getState().activeSessions, path).map((session) => session.id)]),
];

export const withWorktreeSessionsHeld = async <T>(path: string, run: () => Promise<T>): Promise<T> => {
  const release = await holdChildrenInDirectory(path);
  if (!release) throw new Error('Could not read every session in the worktree');
  try {
    return await run();
  } finally {
    release();
  }
};

const sessionIdsStillInWorktree = (sessionIds: readonly string[], path: string): string[] => {
  const root = normalizePath(path);
  const { entityById, activeSessions } = useGlobalSessionsStore.getState();
  const stillInside = sessionIds.filter((id) => {
    const session = entityById.get(id);
    return session !== undefined && root !== null && isInside(resolveGlobalSessionDirectory(session), root);
  });
  return [...new Set([...stillInside, ...sessionsInWorktree(activeSessions, path).map((session) => session.id)])];
};

export const archiveWorktreeSessionsThenRemove = (
  path: string,
  options: Parameters<typeof archiveSessionsThenRemoveWorktree>[0],
): ReturnType<typeof archiveSessionsThenRemoveWorktree> => {
  const isCurrentRuntime = captureRuntimeInstance();
  const onStartRuntime = <T>(run: (sessionIds: string[]) => Promise<T>) => async (sessionIds: string[]): Promise<T> => {
    if (!isCurrentRuntime()) throw new WorktreeKeepStoppedError('switched');
    return run(sessionIds);
  };
  return withWorktreeSessionsHeld(path, () => archiveSessionsThenRemoveWorktree({
    ...options,
    sessionIds: areChildSessionsWindowed() ? sessionIdsStillInWorktree(options.sessionIds, path) : options.sessionIds,
    archiveSessions: onStartRuntime(options.archiveSessions),
    removeWorktree: onStartRuntime(options.removeWorktree),
    restoreSessions: onStartRuntime(options.restoreSessions),
  }));
};

export const activeSessionsInWorktreeNow = (path: string, liveSessions: readonly Session[]): Session[] => {
  const root = normalizePath(path);
  if (!root) return [];
  const listed = useGlobalSessionsStore.getState().activeSessions;
  const listedIds = new Set(listed.map((session) => session.id));
  const merged = new Map(sessionsInWorktree(listed, root).map((session) => [session.id, session]));
  for (const session of liveSessions) {
    if (!listedIds.has(session.id) && !session.time?.archived && isInside(resolveGlobalSessionDirectory(session), root)) merged.set(session.id, session);
  }
  return [...merged.values()];
};

export const readSessionsInWorktree = (childStores: ChildStoreManager, path: string): Session[] => activeSessionsInWorktreeNow(
  path,
  aggregateLiveSessions(Array.from(childStores.children.values(), (store) => store.getState())),
);

export const subscribeSessionsInWorktree = (childStores: ChildStoreManager, notify: () => void, path: string): (() => void) => {
  let released = false;
  let release: (() => void) | null = null;
  void holdChildrenInDirectory(path).then((held) => {
    if (released) held?.();
    else release = held;
  });
  const stopLive = childStores.subscribeAllSelected((state) => state.session, notify);
  const stopGlobal = useGlobalSessionsStore.subscribe((state, previous) => {
    if (state.activeSessions !== previous.activeSessions) notify();
  });
  return () => {
    released = true;
    release?.();
    stopLive();
    stopGlobal();
  };
};

export const worktreeHasWorkInProgress = (sessions: readonly Session[]): boolean => {
  const { activeSessionIds } = useGlobalSessionStatusStore.getState();
  return sessions.some((session) => (
    isLeadSession(session) || activeSessionIds.has(session.id) || hasBackgroundWork(session.id, activeSessionIds)
  ));
};

export type WorktreeUse = 'free' | 'busy' | 'inUse' | 'unknown';

export async function readWorktreeUse(path: string): Promise<WorktreeUse> {
  const root = normalizePath(path) ?? path;
  const statuses = await opencodeClient.getActiveSessionStatuses(root);
  const sessions = sessionsInWorktree(useGlobalSessionsStore.getState().activeSessions, root);
  const currentSessionId = useSessionUIStore.getState().currentSessionId;
  if (isInside(useDirectoryStore.getState().currentDirectory, root) || sessions.some((session) => session.id === currentSessionId)) return 'inUse';
  const shells = useBackgroundShellsStore.getState();
  if ([...shells.byId.values()].some((shell) => isInside(shell.directory, root)) || sessions.some((session) => shells.sessionIds.has(session.id))) {
    return 'busy';
  }
  if (!statuses) return 'unknown';
  if (sessions.some((session) => session.id in statuses)) return 'busy';
  if (!areChildSessionsWindowed()) return 'free';
  const unlisted = Object.keys(statuses).filter((id) => !useGlobalSessionsStore.getState().entityById.has(id));
  const records = await Promise.all(unlisted.map((id) => opencodeClient.getSessionUnscoped(id).catch(() => null)));
  if (records.includes(null)) return 'unknown';
  return records.some((record) => record && isInside(resolveGlobalSessionDirectory(record), root)) ? 'busy' : 'free';
}
