import { create } from 'zustand';

export type MachineWorkDialog =
  | { kind: 'send-project'; directory: string; label: string; machineId?: string; startSession?: { projectId: string; draftId: number } }
  | { kind: 'move-session'; sessionId: string; title: string };

export const useMachineWorkDialogs = create<{ open: MachineWorkDialog | null }>(() => ({ open: null }));

export const openMachineWorkDialog = (dialog: MachineWorkDialog) => useMachineWorkDialogs.setState({ open: dialog });
export const closeMachineWorkDialog = () => useMachineWorkDialogs.setState({ open: null });
