import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useOperatorChildren } from '@/components/chat/workflows/operatorChildren';
import { useLeadReplies } from '@/components/chat/column/leadReplies';
import type { Session } from '@/lib/opencode/model';
import { answeredQuestionKey, getLeadDigest } from '@/lib/sessionLead';
import { openWorkflowQuestions, type WorkflowRun } from '@/lib/workflows/model';
import { useSessionWorkflowRuns, useWorkflowRunsStore } from '@/lib/workflows/store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useLeadSessionSelector } from '@/sync/live-session-hooks';
import { useUIStore } from '@/stores/useUIStore';
import { useLeadDraft, useVisibleDigest } from './useLeadOverview';

type Digest = ReturnType<typeof getLeadDigest>;
const digestByMetadata = new WeakMap<NonNullable<Session['metadata']>, Digest>();
function digestSelector() {
  let previous: Digest = null;
  return (session: Session | undefined) => {
    const metadata = session?.metadata;
    if (!metadata) return undefined;
    if (!digestByMetadata.has(metadata)) {
      const next = getLeadDigest({ metadata });
      const unchanged = previous && next && previous.updatedAt === next.updatedAt && JSON.stringify(previous) === JSON.stringify(next);
      digestByMetadata.set(metadata, unchanged ? previous : next);
    }
    previous = digestByMetadata.get(metadata) ?? null;
    return previous;
  };
}

const waitsForUser = (run: WorkflowRun) => run.state === 'awaiting-approval' || openWorkflowQuestions(run).length > 0;

function useWaitingRuns(sessionId: string | null) {
  const own = useSessionWorkflowRuns(sessionId);
  const children = useOperatorChildren(sessionId ?? '');
  React.useEffect(() => {
    const { bySession, load } = useWorkflowRunsStore.getState();
    for (const { id } of children) {
      const status = bySession[id]?.status;
      if (status !== 'ready' && status !== 'loading') void load(id);
    }
  }, [children]);
  const theirs = useWorkflowRunsStore(useShallow((state) => children.flatMap(({ id }) => state.bySession[id]?.runs.filter(waitsForUser) ?? [])));
  const failed = useWorkflowRunsStore(useShallow((state) => [sessionId ?? '', ...children.map(({ id }) => id)].filter((id) => state.bySession[id]?.status === 'error')));
  const off = useUIStore((state) => !state.agentWorkflowToolEnabled);
  const runs = React.useMemo(() => {
    const titles = new Map(children.map(({ id, title }) => [id, title]));
    return [
      ...own.filter(waitsForUser).map((run) => ({ sessionId: sessionId ?? '', runId: run.id, from: undefined })),
      ...theirs.map((run) => ({ sessionId: run.parentSessionId ?? '', runId: run.id, from: titles.get(run.parentSessionId ?? '') })),
    ];
  }, [children, own, sessionId, theirs]);
  return { runs, runsFailed: !off && failed.length > 0, runsOff: off, reloadRuns: () => { for (const id of failed) void useWorkflowRunsStore.getState().load(id); } };
}

export function useNeedsYou(sessionId: string | null, directory: string | undefined, owner: string | null, visible = true) {
  const active = visible && sessionId !== null && owner !== null;
  const selectDigest = React.useMemo(digestSelector, []);
  const live = useLeadSessionSelector(active ? sessionId : null, directory, selectDigest);
  const listed = useGlobalSessionsStore((state) => !active || live !== undefined ? undefined : selectDigest(state.entityById.get(sessionId)));
  const resolved = live === undefined ? listed : live;
  const digest = resolved ?? null;
  const replies = useLeadReplies(active ? sessionId : '', directory, digest?.updatedAt ?? Number.POSITIVE_INFINITY);
  const { current, sending, isSending } = useLeadDraft(owner ?? '', active ? resolved : undefined);
  const waiting = useWaitingRuns(active ? sessionId : null);
  const openQuestions = digest?.questions.filter((item) => (
    !current.sentAnswers.has(answeredQuestionKey(item)) && !replies.answered.has(answeredQuestionKey(item)) && !replies.answered.has(item.id) && !replies.answered.has(item.title)
  )) ?? [];
  return useVisibleDigest(active, { digest, current, sending, isSending, replies, openQuestions, ...waiting, count: openQuestions.length + waiting.runs.length });
}
export type NeedsYou = ReturnType<typeof useNeedsYou>;
