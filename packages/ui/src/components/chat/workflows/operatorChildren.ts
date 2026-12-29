import React from 'react';

import type { Session } from '@/lib/opencode/model';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';

const NO_SESSIONS: Session[] = [];

const collectOperatorChildren = (rootId: string, sessions: readonly Session[]): Session[] => {
  const byParent = new Map<string, Session[]>();
  for (const session of sessions) {
    if (session.id === rootId && isOperatorChildSession(session)) return NO_SESSIONS;
    const parent = session.parentID;
    if (!parent) continue;
    const siblings = byParent.get(parent);
    if (siblings) siblings.push(session);
    else byParent.set(parent, [session]);
  }
  const found: Session[] = [];
  const seen = new Set([rootId]);
  const visit = (parentId: string) => {
    for (const session of byParent.get(parentId) ?? []) {
      if (seen.has(session.id) || !isOperatorChildSession(session)) continue;
      seen.add(session.id);
      found.push(session);
    }
  };
  visit(rootId);
  for (const child of found) visit(child.id);
  return found.length ? found : NO_SESSIONS;
};

export const useOperatorChildren = (sessionId: string): Session[] => {
  const available = useUIStore(selectWorkflowsShown);
  const activeSessions = useGlobalSessionsStore((state) =>
    available && state.structure.activeChildrenByParentId.has(sessionId) ? state.activeSessions : NO_SESSIONS);
  return React.useMemo(() => collectOperatorChildren(sessionId, activeSessions), [activeSessions, sessionId]);
};
