import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { memoizeSessionListProjection } from '@/stores/sessionListProjection';
import { useDeferredGlobalUpdates, withDeferredGlobalUpdate } from '@/sync/session-event-router';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useAllLiveSessions } from '@/sync/sync-context';
import { indexMultiRunMembers, readMultiRunIdentityWith, readMultiRunMember, type MultiRunIndex, type MultiRunSummary, type SessionReader } from './runs';

export type MultiRunSessions = {
  index: MultiRunIndex;
  sessionById: SessionReader;
};

export const resolveLegacyScope = (session: Session): string | null => normalizePath(
  useSessionUIStore.getState().getWorktreeMetadata(session.id)?.projectDirectory ?? session.directory,
);

export const readRunList = (sessions: readonly Session[]) => {
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  const members = [...sessionById.values()].flatMap((session) => readMultiRunMember(session, resolveLegacyScope) ?? []);
  return { sessionById, members };
};

export const joinRunLists = (
  listed: ReturnType<typeof readRunList>,
  live: ReturnType<typeof readRunList>,
  deferredUpdates: ReturnType<typeof useDeferredGlobalUpdates>,
): MultiRunSessions => {
  const get = (sessionId: string): Session | undefined => {
    const session = live.sessionById.get(sessionId);
    if (session) return session;
    const held = listed.sessionById.get(sessionId);
    return held && withDeferredGlobalUpdate(held, deferredUpdates.get(sessionId));
  };
  const listedMembers = listed.members.flatMap((member) => {
    const session = get(member.session.id) ?? member.session;
    return session === member.session ? member : readMultiRunMember(session, resolveLegacyScope) ?? [];
  });
  const listedIds = new Set(listedMembers.map((member) => member.session.id));
  const liveMembers = live.members.filter((member) => !listedIds.has(member.session.id));
  return { index: indexMultiRunMembers([...listedMembers, ...liveMembers]), sessionById: { get } };
};

export function useMultiRunSessions(): MultiRunSessions {
  const activeSessions = useGlobalSessionsStore((state) => state.activeSessions);
  const deferredUpdates = useDeferredGlobalUpdates();
  const liveSessions = useAllLiveSessions();
  const worktreeMetadata = useSessionUIStore((state) => state.worktreeMetadata);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a legacy run's scope comes from the worktree metadata
  const listed = React.useMemo(() => readRunList(activeSessions), [activeSessions, worktreeMetadata]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a legacy run's scope comes from the worktree metadata
  const live = React.useMemo(() => readRunList(liveSessions), [liveSessions, worktreeMetadata]);
  return React.useMemo(() => joinRunLists(listed, live, deferredUpdates), [deferredUpdates, listed, live]);
}

const isActiveRoot = (session: Session): boolean => !session.time?.archived && !session.parentID;

export function useMultiRunTitle(runKey: string | null): string | null {
  const selectTitle = React.useMemo(() => {
    const title = memoizeSessionListProjection((
      sessions: Session[],
      key: string,
      _worktrees: ReturnType<typeof useSessionUIStore.getState>['worktreeMetadata'],
    ) => {
      let found: string | null = null;
      let members = 0;
      for (const session of sessions) {
        if (!isActiveRoot(session)) continue;
        const identity = readMultiRunIdentityWith(session, resolveLegacyScope);
        if (identity?.key !== key) continue;
        members += 1;
        found = identity.title ?? found ?? identity.groupSlug;
      }
      return members >= 2 ? found : null;
    });
    return (state: ReturnType<typeof useGlobalSessionsStore.getState>): string | null => (
      runKey ? title(state.activeSessions, runKey, useSessionUIStore.getState().worktreeMetadata) : null
    );
  }, [runKey]);
  useSessionUIStore((state) => state.worktreeMetadata);
  return useGlobalSessionsStore(selectTitle);
}

export function useMultiRunMemberIds(sessionId: string | null): readonly string[] {
  const selectMembers = React.useMemo(() => {
    const members = memoizeSessionListProjection((
      sessions: Session[],
      key: string,
      _worktrees: ReturnType<typeof useSessionUIStore.getState>['worktreeMetadata'],
    ) => {
      const ids = sessions
        .filter((session) => isActiveRoot(session) && readMultiRunIdentityWith(session, resolveLegacyScope)?.key === key)
        .map((session) => session.id);
      return ids.length >= 2 ? ids.join('\n') : '';
    });
    return (state: ReturnType<typeof useGlobalSessionsStore.getState>): string => {
      if (!sessionId) return '';
      const own = state.entityById.get(sessionId);
      const key = own && isActiveRoot(own) ? readMultiRunIdentityWith(own, resolveLegacyScope)?.key : undefined;
      if (!key) return '';
      return members(state.activeSessions, key, useSessionUIStore.getState().worktreeMetadata);
    };
  }, [sessionId]);
  useSessionUIStore((state) => state.worktreeMetadata);
  const joined = useGlobalSessionsStore(selectMembers);
  return React.useMemo(() => (joined ? joined.split('\n') : []), [joined]);
}

export type MultiRunLookup = { run: MultiRunSummary | null; sessionById: SessionReader };

export function useMultiRun(runKey: string | null): MultiRunLookup {
  const { index, sessionById } = useMultiRunSessions();
  return { run: runKey ? index.runs.get(runKey) ?? null : null, sessionById };
}
