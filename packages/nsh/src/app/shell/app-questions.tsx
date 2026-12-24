import { cleanup, effect, signal } from "nsh";

import { useMachineUpdateConfirm } from "@/lib/locations/machine-update";
import { getOpenCodeTrustSnapshot, settleOpenCodeTrust, subscribeOpenCodeTrust } from "@/lib/opencodeTrust";
import {
  answerOperatorChildrenDoneQuestion,
  getOperatorChildrenDoneQuestion,
  subscribeOperatorChildrenDoneQuestion,
} from "@/sync/operator-children-done";

import { select } from "../../state/bind";
import { MachineUpdateConfirmDialog } from "../../ui/machine-update-action";
import { OpenCodeTrustDialog } from "../../ui/open-code-trust-dialog";
import { OperatorChildrenDoneDialog } from "../../ui/operator-children-done-dialog";

export function AppQuestions(props: { sheet?: boolean }) {
  const done = signal(getOperatorChildrenDoneQuestion());
  const trust = signal(getOpenCodeTrustSnapshot());
  const pendingUpdate = select(useMachineUpdateConfirm, (state) => state.pending);
  cleanup(subscribeOperatorChildrenDoneQuestion(() => done.set(getOperatorChildrenDoneQuestion())));
  cleanup(subscribeOpenCodeTrust(() => trust.set(getOpenCodeTrustSnapshot())));
  return (
    <>
      <OperatorChildrenDoneDialog sheet={props.sheet} question={done()} answerOperatorChildrenDoneQuestion={answerOperatorChildrenDoneQuestion} />
      <OpenCodeTrustDialog testID="open-code-trust" request={trust()} settleOpenCodeTrust={settleOpenCodeTrust} />
      <MachineUpdateConfirmDialog testID="machine-update-confirm" pending={pendingUpdate()} onClose={() => useMachineUpdateConfirm.setState({ pending: null })} />
    </>
  );
}
