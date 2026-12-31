import { isVSCodeRuntime } from '@/lib/desktop';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { panelWorkflowRunOfPage } from './model';
import { getWorkflowProjectScope } from './project';

import { useUIStore } from '@/stores/useUIStore';
import { selectWorkflowsShown, selectWorkflowsSurfaceAvailable } from '@/lib/workflows/availability';

export { beginDraftSubmission, ownsDraftSubmission, useWorkflowDraft, useWorkflowPanelStore, workflowDraftKey, type WorkflowPanelScreen } from './panel-selection';

export const useWorkflowsSurfaceShown = (directory: string | null): boolean => {
  const available = useUIStore(selectWorkflowsSurfaceAvailable);
  return available && directory !== null;
};

export const isWorkflowsSurfaceShown = (directory: string | null): boolean => (
  selectWorkflowsSurfaceAvailable(useUIStore.getState()) && directory !== null
);

export const openWorkflowRunInPanel = (directory: string, sessionId: string, runId: string, view?: 'script'): Promise<boolean | 'cancelled'> => (
  useUIStore.getState().openWorkflowRunInPanel(directory, sessionId, runId, getWorkflowProjectScope(directory)?.savedDirectory ?? directory, view)
);

const PANEL_QUESTION_WAIT_MS = 10_000;

export const workflowPanelAvailable = (): boolean => !isVSCodeRuntime() && selectWorkflowsShown(useUIStore.getState());

const panelQuestionRunOf = (sessionId: string): string | null => {
  for (const page of useGlobalBlockingRequestsStore.getState().bySession.get(sessionId)?.pages ?? []) {
    const runId = panelWorkflowRunOfPage(page.id);
    if (runId) return runId;
  }
  return null;
};

const openRun = (sessionId: string, directory: string | null, runId: string): void => {
  const target = directory ?? useSessionUIStore.getState().getDirectoryForSession(sessionId);
  if (target) void openWorkflowRunInPanel(target, sessionId, runId);
};

export const revealPanelQuestion = (sessionId: string, directory: string | null): void => {
  if (!workflowPanelAvailable()) return;
  const runId = panelQuestionRunOf(sessionId);
  if (runId) {
    openRun(sessionId, directory, runId);
    return;
  }
  let cancel = () => {};
  const unsubscribe = useGlobalBlockingRequestsStore.subscribe(() => {
    const found = panelQuestionRunOf(sessionId);
    if (!found) return;
    unsubscribe();
    cancel();
    if (useSessionUIStore.getState().currentSessionId === sessionId) openRun(sessionId, directory, found);
  });
  cancel = afterDelay(PANEL_QUESTION_WAIT_MS, unsubscribe);
};

export const openWorkflowRunFromLink = (sessionId: string, runId: string): void => {
  if (workflowPanelAvailable()) openRun(sessionId, null, runId);
};
