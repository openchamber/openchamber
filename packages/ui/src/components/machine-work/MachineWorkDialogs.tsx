import { closeMachineWorkDialog, useMachineWorkDialogs } from './machineWorkDialogState';
import { MoveSessionToMachineDialog } from './MoveSessionToMachineDialog';
import { UseProjectOnMachineDialog } from './UseProjectOnMachineDialog';

export function MachineWorkDialogs() {
  const open = useMachineWorkDialogs((state) => state.open);
  if (!open) return null;
  if (open.kind === 'use-project') return <UseProjectOnMachineDialog key={`${open.directory}:${open.machineId ?? ''}`} directory={open.directory} label={open.label} machineId={open.machineId ?? null} next={open.next} onClose={closeMachineWorkDialog} />;
  return <MoveSessionToMachineDialog key={`${open.source ?? ''}:${open.sessionId}:${open.machineId}`} sessionId={open.sessionId} title={open.title} machineId={open.machineId} source={open.source ?? null} onClose={closeMachineWorkDialog} />;
}
