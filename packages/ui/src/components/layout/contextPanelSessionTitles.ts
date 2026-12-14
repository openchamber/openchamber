import React from 'react';
import { useI18n } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { sessionDisplayTitle, type AgentLabelLocalization } from '@/lib/sessionDisplayTitle';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useChildStoreManager } from '@/sync/sync-context';

type SessionSlice = {
  session: readonly Session[];
};

export const EMPTY_SESSION_TITLE_MAP: ReadonlyMap<string, string> = new Map<string, string>();

export const areTitleMapsEqual = (a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean => {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) {
    if (b.get(key) !== value) return false;
  }
  return true;
};

const getSessionUpdatedAt = (session: Session): number => {
  const updatedAt = session.time?.updated;
  return typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : 0;
};

export const buildSessionTitleMap = (
  states: Iterable<SessionSlice>,
  sessionIDs: readonly string[],
  localize?: AgentLabelLocalization,
): ReadonlyMap<string, string> => {
  if (sessionIDs.length === 0) return EMPTY_SESSION_TITLE_MAP;
  const wanted = new Set(sessionIDs);
  const updatedAtById = new Map<string, number>();
  const next = new Map<string, string>();
  for (const state of states) {
    for (const session of state.session) {
      if (!wanted.has(session.id)) continue;
      const title = sessionDisplayTitle(session, localize);
      if (!title) continue;
      const updatedAt = getSessionUpdatedAt(session);
      const seenAt = updatedAtById.get(session.id);
      if (seenAt !== undefined && seenAt > updatedAt) continue;
      updatedAtById.set(session.id, updatedAt);
      next.set(session.id, title);
    }
  }
  return next.size === 0 ? EMPTY_SESSION_TITLE_MAP : next;
};

export const getSessionIDFromDedupeKey = (dedupeKey: string | undefined): string | null => {
  if (!dedupeKey || !dedupeKey.startsWith('session:')) {
    return null;
  }

  const sessionID = dedupeKey.slice('session:'.length).trim();
  return sessionID || null;
};

export const useSessionTitleMap = (sessionIDs: readonly string[]): ReadonlyMap<string, string> => {
  const { locale, t } = useI18n();
  const childStores = useChildStoreManager();
  const snapshotRef = React.useRef<ReadonlyMap<string, string>>(EMPTY_SESSION_TITLE_MAP);
  const sessionIDsRef = React.useRef<readonly string[]>(sessionIDs);

  sessionIDsRef.current = sessionIDs;
  const wanted = sessionIDs.length > 0;

  return React.useSyncExternalStore(
    React.useCallback(
      (notify: () => void) => {
        if (!wanted) return () => undefined;
        const unsubscribeChildStores = childStores.subscribeAllSelected((state) => state.session, notify);
        const unsubscribeGlobal = useGlobalSessionsStore.subscribe((state, previous) => {
          if (state.entityById === previous.entityById) return;
          for (const id of sessionIDsRef.current) {
            const next = state.entityById.get(id);
            const prev = previous.entityById.get(id);
            if (next?.time?.updated !== prev?.time?.updated || sessionDisplayTitle(next) !== sessionDisplayTitle(prev)) {
              notify();
              return;
            }
          }
        });
        return () => {
          unsubscribeChildStores();
          unsubscribeGlobal();
        };
      },
      [childStores, wanted],
    ),
    React.useCallback(() => {
      const ids = sessionIDsRef.current;
      if (ids.length === 0) return EMPTY_SESSION_TITLE_MAP;
      const entityById = useGlobalSessionsStore.getState().entityById;
      const globalSessions = ids.flatMap((id) => {
        const session = entityById.get(id);
        return session ? [session] : [];
      });
      const liveStates = Array.from(childStores.children.values(), (store) => store.getState());
      const states = globalSessions.length > 0 ? [...liveStates, { session: globalSessions }] : liveStates;
      const next = buildSessionTitleMap(states, ids, { locale, t });
      if (areTitleMapsEqual(snapshotRef.current, next)) {
        return snapshotRef.current;
      }
      snapshotRef.current = next;
      return next;
    }, [childStores, locale, t]),
    () => EMPTY_SESSION_TITLE_MAP,
  );
};
