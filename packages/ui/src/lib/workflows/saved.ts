import React from 'react';
import { create } from 'zustand';

import { useUIStore } from '@/stores/useUIStore';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { everyDelay } from '@/lib/timing/everyDelay';
import { useDirectorySync } from '@/sync/sync-context';
import { fetchSavedWorkflows, type SavedWorkflow } from './api';

interface SavedWorkflowsState {
  byDirectory: Record<string, SavedWorkflow[]>;
  load: (directory: string) => Promise<void>;
}

const NONE: SavedWorkflow[] = [];

const latestRead = new Map<string, number>();

export const useSavedWorkflowsStore = create<SavedWorkflowsState>((set) => ({
  byDirectory: {},
  load: async (directory) => {
    const read = (latestRead.get(directory) ?? 0) + 1;
    latestRead.set(directory, read);
    const workflows = await fetchSavedWorkflows(directory).catch(() => null);
    if (workflows && latestRead.get(directory) === read) set((state) => ({ byDirectory: { ...state.byDirectory, [directory]: workflows } }));
  },
}));

export const useSavedWorkflows = (directory: string | null): SavedWorkflow[] => {
  const available = useUIStore(selectWorkflowsShown);
  const saved = useSavedWorkflowsStore((state) => (directory ? state.byDirectory[directory] : undefined) ?? NONE);
  const load = useSavedWorkflowsStore((state) => state.load);
  React.useEffect(() => {
    if (available && directory) void load(directory);
  }, [available, directory, load]);
  return available ? saved : NONE;
};

const SAVED_REFRESH_MS = 60_000;

export const useSavedWorkflowsRefresh = (directory: string | null, triggeredRuns: string) => {
  const load = useSavedWorkflowsStore((state) => state.load);
  React.useEffect(() => {
    if (!directory) return undefined;
    void load(directory);
    return everyDelay(SAVED_REFRESH_MS, () => void load(directory));
  }, [directory, load, triggeredRuns]);
};

export const useReloadSavedAfterSession = (sessionId: string | null, savedDirectory: string | null) => {
  const status = useDirectorySync((state) => (sessionId ? state.session_status[sessionId]?.type ?? 'idle' : 'idle'), savedDirectory ?? undefined);
  const previous = React.useRef(status);
  React.useEffect(() => {
    const was = previous.current;
    previous.current = status;
    if (savedDirectory && was !== 'idle' && status === 'idle') void useSavedWorkflowsStore.getState().load(savedDirectory);
  }, [savedDirectory, status]);
};
