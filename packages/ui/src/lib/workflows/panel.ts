import { create } from 'zustand';

import { isVSCodeRuntime } from '@/lib/desktop';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { panelWorkflowRunOfPage } from './model';
import type { NewWorkflowDraft, NewWorkflowPreset } from './newWorkflow';
import { getWorkflowProjectScope } from './project';

import { openMobileWorkspace } from '@/lib/mobileWorkspaceTabs';
import { useUIStore } from '@/stores/useUIStore';
import { selectWorkflowsShown, selectWorkflowsSurfaceAvailable } from '@/lib/workflows/availability';

export type WorkflowPanelScreen =
  | { kind: 'run' }
  | { kind: 'list' }
  | { kind: 'saved'; name: string }
  | { kind: 'new'; edit: string | null };

const EMPTY_DRAFT: NewWorkflowDraft = { task: '', start: 'manual', when: '' };

export const workflowDraftKey = (scope: string, edit: string | null): string => `${scope}\n${edit ?? ''}`;

interface WorkflowPanelState {
  selectedBySession: Record<string, string>;
  screenByScope: Record<string, WorkflowPanelScreen>;
  writerByScope: Record<string, string>;
  draftByForm: Record<string, NewWorkflowDraft>;
  revealed: number;
  select: (sessionId: string, runId: string) => void;
  showScreen: (scope: string, screen: WorkflowPanelScreen) => void;
  openForm: (scope: string, edit: string | null, preset: NewWorkflowPreset | null) => void;
  patchDraft: (form: string, change: Partial<NewWorkflowDraft>) => void;
  finishForm: (scope: string, edit: string | null, writer: string | null) => void;
  reveal: (scope: string) => void;
  reset: () => void;
}

const INITIAL = { selectedBySession: {}, screenByScope: {}, writerByScope: {}, draftByForm: {}, revealed: 0 };

export const useWorkflowPanelStore = create<WorkflowPanelState>((set) => ({
  ...INITIAL,
  select: (sessionId, runId) => set((state) => ({ selectedBySession: { ...state.selectedBySession, [sessionId]: runId } })),
  showScreen: (scope, screen) => set((state) => ({ screenByScope: { ...state.screenByScope, [scope]: screen } })),
  openForm: (scope, edit, preset) => set((state) => ({
    screenByScope: { ...state.screenByScope, [scope]: { kind: 'new', edit } },
    draftByForm: preset ? {
      ...state.draftByForm,
      [workflowDraftKey(scope, edit)]: { ...preset, submission: state.draftByForm[workflowDraftKey(scope, edit)]?.submission },
    } : state.draftByForm,
  })),
  patchDraft: (form, change) => set((state) => ({
    draftByForm: { ...state.draftByForm, [form]: { ...(state.draftByForm[form] ?? EMPTY_DRAFT), ...change } },
  })),
  finishForm: (scope, edit, writer) => set((state) => {
    const { [workflowDraftKey(scope, edit)]: _finished, ...draftByForm } = state.draftByForm;
    return { draftByForm, writerByScope: writer ? { ...state.writerByScope, [scope]: writer } : state.writerByScope };
  }),
  reveal: (scope) => set((state) => ({ revealed: state.revealed + 1, screenByScope: { ...state.screenByScope, [scope]: { kind: 'run' } } })),
  reset: () => set(INITIAL),
}));

let lastSubmission = 0;

export const beginDraftSubmission = (form: string): number => {
  lastSubmission += 1;
  useWorkflowPanelStore.getState().patchDraft(form, { submission: lastSubmission });
  return lastSubmission;
};

export const ownsDraftSubmission = (form: string, submission: number): boolean => (
  useWorkflowPanelStore.getState().draftByForm[form]?.submission === submission
);

export const useWorkflowDraft = (form: string): NewWorkflowDraft => (
  useWorkflowPanelStore((state) => state.draftByForm[form]) ?? EMPTY_DRAFT
);

export const useWorkflowsSurfaceShown = (directory: string | null): boolean => {
  const available = useUIStore(selectWorkflowsSurfaceAvailable);
  return available && directory !== null;
};

export const isWorkflowsSurfaceShown = (directory: string | null): boolean => (
  selectWorkflowsSurfaceAvailable(useUIStore.getState()) && directory !== null
);

export const openWorkflowRunInPanel = (directory: string, sessionId: string, runId: string): void => {
  useWorkflowPanelStore.getState().select(sessionId, runId);
  useWorkflowPanelStore.getState().reveal(getWorkflowProjectScope(directory)?.savedDirectory ?? directory);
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
