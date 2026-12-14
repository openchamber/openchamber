import { MachineUpdateConfirmDialog } from "./machine-update-action";
import { MachineWorkDialogs } from "./machine-work-dialogs";
import { OperatorChildrenDoneDialog } from "./operator-children-done-dialog";
import { SharedTrustConfirmDialog } from "./shared-trust-confirm-dialog";

export function GlobalQuestionDialogs() {
  return (
    <>
      <SharedTrustConfirmDialog />
      <OperatorChildrenDoneDialog />
      <MachineWorkDialogs />
      <MachineUpdateConfirmDialog />
    </>
  );
}
