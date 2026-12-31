import { create } from 'zustand';
import { updateDesktopSettings } from '@/lib/persistence';
import { createWorkstreamId, WORKSTREAM_NAME_MAX, WORKSTREAMS_MAX, type Workstream } from '@/lib/workstreams';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

export type WorkstreamSessionTarget = { directory: string; sessionId: string };

type WorkstreamsUiState = {
  createRequest: { target: WorkstreamSessionTarget | null } | null;
  renameRequest: { id: string } | null;
  manageOpen: boolean;
};

export const useWorkstreamsUiStore = create<WorkstreamsUiState>(() => ({
  createRequest: null,
  renameRequest: null,
  manageOpen: false,
}));

const saveWorkstreams = (workstreams: Workstream[]): void => {
  useSessionDisplayStore.getState().setWorkstreams(workstreams);
  void updateDesktopSettings({ workstreams: useSessionDisplayStore.getState().workstreams });
};

export const requestNewWorkstream = (target: WorkstreamSessionTarget | null = null): void => {
  useWorkstreamsUiStore.setState({ createRequest: { target } });
};

export const closeNewWorkstream = (): void => {
  useWorkstreamsUiStore.setState({ createRequest: null });
};

export const requestRenameWorkstream = (id: string): void => {
  useWorkstreamsUiStore.setState({ renameRequest: { id } });
};

export const closeRenameWorkstream = (): void => {
  useWorkstreamsUiStore.setState({ renameRequest: null });
};

export const openManageWorkstreams = (): void => {
  useWorkstreamsUiStore.setState({ manageOpen: true });
};

export const closeManageWorkstreams = (): void => {
  useWorkstreamsUiStore.setState({ manageOpen: false });
};

export const createWorkstream = (name: string): Workstream | null => {
  const trimmed = name.trim().slice(0, WORKSTREAM_NAME_MAX);
  const workstreams = useSessionDisplayStore.getState().workstreams;
  if (!trimmed || workstreams.length >= WORKSTREAMS_MAX) return null;
  const workstream: Workstream = { id: createWorkstreamId(), name: trimmed };
  saveWorkstreams([...workstreams, workstream]);
  return workstream;
};

export const renameWorkstream = (id: string, name: string): boolean => {
  const trimmed = name.trim().slice(0, WORKSTREAM_NAME_MAX);
  const workstreams = useSessionDisplayStore.getState().workstreams;
  if (!trimmed || !workstreams.some((workstream) => workstream.id === id)) return false;
  saveWorkstreams(workstreams.map((workstream) => (workstream.id === id ? { ...workstream, name: trimmed } : workstream)));
  return true;
};

export const archiveWorkstream = (id: string, archived = true): void => {
  const workstreams = useSessionDisplayStore.getState().workstreams;
  if (!workstreams.some((workstream) => workstream.id === id)) return;
  saveWorkstreams(workstreams.map((workstream) => {
    if (workstream.id !== id) return workstream;
    if (!archived) {
      const { archivedAt: _archivedAt, ...active } = workstream;
      return active;
    }
    return { ...workstream, archivedAt: workstream.archivedAt ?? Date.now() };
  }));
};

export const deleteWorkstream = (id: string): void => {
  const workstreams = useSessionDisplayStore.getState().workstreams;
  if (!workstreams.some((workstream) => workstream.id === id)) return;
  saveWorkstreams(workstreams.filter((workstream) => workstream.id !== id));
};
