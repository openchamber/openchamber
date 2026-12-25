import React from 'react';
import { useSession } from '@/sync/sync-context';
import { getSessionGoal, type SessionGoalPayload } from '@/lib/sessionGoalMetadata';
import { fetchGoalObjectiveContent } from '@/lib/goalObjectiveFiles';
import { useUIStore } from '@/stores/useUIStore';
import type { SmallModelAvailability } from '@/stores/useSmallModelStore';
import type { SessionGoalChecker } from '@/stores/ui/types';
import { selectSafetyNetAvailable, useRoutingStore } from '@/stores/useRoutingStore';
import { useSmallModelAvailability } from '@/hooks/useSmallModelAvailability';

export interface SessionGoalState {
  goal: SessionGoalPayload | null;
  enabled: boolean;
}

export function useSessionGoal(sessionId: string, directory?: string): SessionGoalState {
  const session = useSession(sessionId, directory);
  const enabled = useUIStore((state) => state.sessionGoalEnabled);
  return {
    goal: getSessionGoal(session),
    enabled,
  };
}

export function selectGoalCheckAvailable(
  jevAvailable: boolean,
  checker: SessionGoalChecker,
  smallModel: SmallModelAvailability,
): boolean {
  return (jevAvailable && checker === 'classifier') || smallModel !== 'unavailable';
}

export function useGoalCheckAvailable(directory: string | undefined, active: boolean): boolean {
  const jevAvailable = useRoutingStore(selectSafetyNetAvailable);
  const checker = useUIStore((state) => state.sessionGoalChecker);
  const jevChecks = jevAvailable && checker === 'classifier';
  const smallModel = useSmallModelAvailability(directory, active && !jevChecks);
  return selectGoalCheckAvailable(jevAvailable, checker, smallModel);
}

const OBJECTIVE_CONTENT_CACHE_MAX = 64;
type ObjectiveContent = { readonly request: Promise<string | null>; content: string | null };
const objectiveContentByFetchKey = new Map<string, ObjectiveContent>();

export function useGoalObjectiveContent(sessionId: string, goal: SessionGoalPayload | null): string | null {
  const [, showFetched] = React.useReducer((count: number) => count + 1, 0);
  const fetchKey = goal?.objectiveFile ? `${sessionId}:${goal.id}:${goal.updatedAt}` : '';

  React.useEffect(() => {
    if (!fetchKey) return undefined;
    let alive = true;
    let entry = objectiveContentByFetchKey.get(fetchKey);
    if (!entry) {
      const added: ObjectiveContent = { request: fetchGoalObjectiveContent(sessionId), content: null };
      void added.request.then((content) => { added.content = content; });
      entry = added;
      objectiveContentByFetchKey.set(fetchKey, entry);
      if (objectiveContentByFetchKey.size > OBJECTIVE_CONTENT_CACHE_MAX) {
        const oldest = objectiveContentByFetchKey.keys().next().value;
        if (oldest !== undefined) objectiveContentByFetchKey.delete(oldest);
      }
    }
    if (entry.content !== null) return undefined;
    void entry.request.then(() => {
      if (alive) showFetched();
    });
    return () => {
      alive = false;
    };
  }, [fetchKey, sessionId]);

  if (!goal) return null;
  return goal.objectiveFile ? objectiveContentByFetchKey.get(fetchKey)?.content ?? null : goal.objective;
}
