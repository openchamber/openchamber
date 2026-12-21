import React from 'react';

import { fetchMessagesForSession } from '@/sync/session-actions';
import { fetchWorkflowRunDetail } from './api';
import type { WorkflowRun, WorkflowRunDetail } from './model';

type DetailState = { detail: WorkflowRunDetail | null; failed: boolean };

export const useWorkflowRunDetail = (run: WorkflowRun, scriptDirectory: string | null, wanted: boolean): DetailState => {
  const [state, setState] = React.useState<DetailState & { key: string }>({ key: '', detail: null, failed: false });
  const key = `${run.id}:${run.state}:${run.endedAt ?? ''}:${scriptDirectory ?? ''}`;
  React.useEffect(() => {
    if (!wanted) return undefined;
    let current = true;
    fetchWorkflowRunDetail({ id: run.id, directory: run.directory }, scriptDirectory)
      .then((detail) => { if (current) setState({ key, detail, failed: false }); })
      .catch(() => { if (current) setState((previous) => ({ key, detail: previous.detail?.runId === run.id ? previous.detail : null, failed: true })); });
    return () => { current = false; };
  }, [key, run.id, run.directory, scriptDirectory, wanted]);
  const own = state.detail?.runId === run.id ? state.detail : null;
  return { detail: own, failed: state.key === key && state.failed };
};

export const useAgentSessionHistory = (sessionId: string | undefined, directory: string): void => {
  React.useEffect(() => {
    if (sessionId) void fetchMessagesForSession(sessionId, directory).catch(() => undefined);
  }, [directory, sessionId]);
};
