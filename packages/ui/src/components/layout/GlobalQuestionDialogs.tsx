import { MachineWorkDialogs } from '@/components/machine-work/MachineWorkDialogs';
import { SharedTrustConfirmDialog } from '@/components/projects/SharedTrustConfirmDialog';
import { OperatorChildrenDoneDialog } from '@/components/session/OperatorChildrenDoneDialog';

export const GlobalQuestionDialogs = () => (
  <>
    <SharedTrustConfirmDialog />
    <OperatorChildrenDoneDialog />
    <MachineWorkDialogs />
  </>
);
