import React from 'react';

import { useI18n } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { useSessionWorkflowRuns } from '@/lib/workflows/store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { WorkflowRunCard } from './WorkflowRunCard';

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

const useOperatorChildren = (sessionId: string): Session[] => {
  const available = useUIStore(selectWorkflowsShown);
  const activeSessions = useGlobalSessionsStore((state) =>
    available && state.structure.activeChildrenByParentId.has(sessionId) ? state.activeSessions : NO_SESSIONS);
  return React.useMemo(() => collectOperatorChildren(sessionId, activeSessions), [activeSessions, sessionId]);
};

const ChildApprovals = React.memo(function ChildApprovals({ id, title }: Pick<Session, 'id' | 'title'>) {
  const { t } = useI18n();
  const pending = useSessionWorkflowRuns(id).filter((run) => run.state === 'awaiting-approval');
  if (pending.length === 0) return null;
  return (
    <>
      {pending.map((run) => (
        <div key={run.id} data-operator-child-workflow={id}>
          <div dir="auto" className="truncate typography-meta text-muted-foreground">
            {t('chat.workflow.proposedBy', { title: title || t('sessions.sidebar.session.untitled') })}
          </div>
          <WorkflowRunCard sessionId={id} runId={run.id} />
        </div>
      ))}
    </>
  );
});

export const OperatorChildWorkflowApprovals: React.FC<{ sessionId: string }> = ({ sessionId }) => {
  const children = useOperatorChildren(sessionId);
  if (children.length === 0) return null;
  return (
    <div className="chat-message-column">
      {children.map((child) => <ChildApprovals key={child.id} id={child.id} title={child.title} />)}
    </div>
  );
};
