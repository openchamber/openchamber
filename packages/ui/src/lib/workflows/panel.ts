import { create } from 'zustand';

import { isVSCodeRuntime } from '@/lib/desktop';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { panelWorkflowRunOfPage } from './model';

import type { ContextPanelMode } from '@/lib/surfaces/modes';
import { openMobileWorkspace } from '@/lib/mobileWorkspaceTabs';
import { useUIStore } from '@/stores/useUIStore';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { getWorkflowProjectScope, useWorkflowProjectScope } from './project';
import { isRunInScope } from './project-scope';
import { useSavedWorkflows, useSavedWorkflowsStore } from './saved';
import { useProjectWorkflowRuns, useWorkflowRunsStore } from './store';

interface WorkflowPanelState {
  selectedBySession: Record<string, string>;
  revealed: number;
  select: (sessionId: string, runId: string) => void;
  reveal: () => void;
}

export const useWorkflowPanelStore = create<WorkflowPanelState>((set) => ({
  selectedBySession: {},
  revealed: 0,
  select: (sessionId, runId) => set((state) => ({ selectedBySession: { ...state.selectedBySession, [sessionId]: runId } })),
  reveal: () => set((state) => ({ revealed: state.revealed + 1 })),
}));

type PanelTabs = readonly { mode: ContextPanelMode }[];

export const useWorkflowsSurfaceShown = (tabs: PanelTabs, directory: string | null): boolean => {
  const available = useUIStore(selectWorkflowsShown);
  const scope = useWorkflowProjectScope(directory);
  const runs = useProjectWorkflowRuns(scope);
  const saved = useSavedWorkflows(scope?.savedDirectory ?? null);
  return available && (runs.length > 0 || saved.length > 0 || tabs.some((tab) => tab.mode === 'workflows'));
};

export const isWorkflowsSurfaceShown = (tabs: PanelTabs, directory: string | null): boolean => {
  if (!selectWorkflowsShown(useUIStore.getState())) return false;
  if (tabs.some((tab) => tab.mode === 'workflows')) return true;
  const scope = getWorkflowProjectScope(directory);
  if (!scope) return false;
  const hasRun = Object.values(useWorkflowRunsStore.getState().bySession)
    .some((entry) => entry.runs.some((run) => isRunInScope(run.directory, scope)));
  return hasRun || (useSavedWorkflowsStore.getState().byDirectory[scope.savedDirectory]?.length ?? 0) > 0;
};

export const openWorkflowRunInPanel = (directory: string, sessionId: string, runId: string): void => {
  useWorkflowPanelStore.getState().select(sessionId, runId);
  useWorkflowPanelStore.getState().reveal();
  if (useUIStore.getState().isMobile) openMobileWorkspace({ tab: 'workflows' });
  else useUIStore.getState().openContextPanelTab(directory, { mode: 'workflows' });
};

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
  if (target) openWorkflowRunInPanel(target, sessionId, runId);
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
