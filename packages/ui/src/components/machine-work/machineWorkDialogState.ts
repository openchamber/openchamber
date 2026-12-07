import { create } from 'zustand';

type MachineWorkDialog =
  | { kind: 'use-project'; directory: string; label: string; machineId?: string; next?: ProjectUseNext }
  | { kind: 'move-session'; sessionId: string; title: string; machineId: string; source?: string | null };

export type ProjectUseNext =
  | { kind: 'draft'; projectId: string; draftId: number }
  | { kind: 'move'; sessionId: string; title: string };

export const useMachineWorkDialogs = create<{ open: MachineWorkDialog | null }>(() => ({ open: null }));

export const openMachineWorkDialog = (dialog: MachineWorkDialog) => useMachineWorkDialogs.setState({ open: dialog });
export const closeMachineWorkDialog = () => useMachineWorkDialogs.setState({ open: null });
