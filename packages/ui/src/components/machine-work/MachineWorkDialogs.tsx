import { closeMachineWorkDialog, useMachineWorkDialogs } from './machineWorkDialogState';
import { MoveSessionToMachineDialog } from './MoveSessionToMachineDialog';
import { SendProjectDialog } from './SendProjectDialog';

export function MachineWorkDialogs() {
  const open = useMachineWorkDialogs((state) => state.open);
  if (!open) return null;
  if (open.kind === 'send-project') return <SendProjectDialog key={`${open.directory}:${open.machineId ?? ''}`} directory={open.directory} label={open.label} machineId={open.machineId ?? null} startSession={open.startSession ?? null} onClose={closeMachineWorkDialog} />;
  return <MoveSessionToMachineDialog key={open.sessionId} sessionId={open.sessionId} title={open.title} onClose={closeMachineWorkDialog} />;
}
