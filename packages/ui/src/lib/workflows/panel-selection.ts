import { create } from 'zustand';

import type { NewWorkflowDraft, NewWorkflowPreset } from './newWorkflow';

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
  scriptRequest: string | null;
  select: (sessionId: string, runId: string) => void;
  showScreen: (scope: string, screen: WorkflowPanelScreen) => void;
  openForm: (scope: string, edit: string | null, preset: NewWorkflowPreset | null) => void;
  patchDraft: (form: string, change: Partial<NewWorkflowDraft>) => void;
  finishForm: (scope: string, edit: string | null, writer: string | null) => void;
  reveal: (scope: string, scriptRequest?: string | null) => void;
  reset: () => void;
}

const INITIAL = { selectedBySession: {}, screenByScope: {}, writerByScope: {}, draftByForm: {}, revealed: 0, scriptRequest: null };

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
  reveal: (scope, scriptRequest = null) => set((state) => ({ revealed: state.revealed + 1, scriptRequest, screenByScope: { ...state.screenByScope, [scope]: { kind: 'run' } } })),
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
