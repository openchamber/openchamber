import { create } from 'zustand';

interface WorkflowPanelState {
  selectedBySession: Record<string, string>;
  select: (sessionId: string, runId: string) => void;
}

export const useWorkflowPanelStore = create<WorkflowPanelState>((set) => ({
  selectedBySession: {},
  select: (sessionId, runId) => set((state) => ({ selectedBySession: { ...state.selectedBySession, [sessionId]: runId } })),
}));
