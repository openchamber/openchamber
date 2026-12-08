import { MachineWorkDialogs } from '@/components/machine-work/MachineWorkDialogs';
import { MachineUpdateConfirmDialog } from '@/components/sections/machines/MachineUpdateAction';
import { SharedTrustConfirmDialog } from '@/components/projects/SharedTrustConfirmDialog';
import { OperatorChildrenDoneDialog } from '@/components/session/OperatorChildrenDoneDialog';

export const GlobalQuestionDialogs = () => (
  <>
    <SharedTrustConfirmDialog />
    <OperatorChildrenDoneDialog />
    <MachineWorkDialogs />
    <MachineUpdateConfirmDialog />
  </>
);
