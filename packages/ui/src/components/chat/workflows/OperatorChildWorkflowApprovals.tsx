import React from 'react';

import { useI18n } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { useSessionWorkflowRuns } from '@/lib/workflows/store';
import { useOperatorChildren } from './operatorChildren';
import { WorkflowRunCard } from './WorkflowRunCard';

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
