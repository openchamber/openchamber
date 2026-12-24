import { cleanup, effect, signal } from "nsh";

import { getOpenCodeTrustSnapshot, settleOpenCodeTrust, subscribeOpenCodeTrust } from "@/lib/opencodeTrust";
import {
  answerOperatorChildrenDoneQuestion,
  getOperatorChildrenDoneQuestion,
  subscribeOperatorChildrenDoneQuestion,
} from "@/sync/operator-children-done";

import { OpenCodeTrustDialog } from "../../ui/open-code-trust-dialog";
import { OperatorChildrenDoneDialog } from "../../ui/operator-children-done-dialog";

export function AppQuestions(props: { sheet?: boolean }) {
  const done = signal(getOperatorChildrenDoneQuestion());
  const trust = signal(getOpenCodeTrustSnapshot());
  cleanup(subscribeOperatorChildrenDoneQuestion(() => done.set(getOperatorChildrenDoneQuestion())));
  cleanup(subscribeOpenCodeTrust(() => trust.set(getOpenCodeTrustSnapshot())));
  return (
    <>
      <OperatorChildrenDoneDialog sheet={props.sheet} question={done()} answerOperatorChildrenDoneQuestion={answerOperatorChildrenDoneQuestion} />
      <OpenCodeTrustDialog testID="open-code-trust" request={trust()} settleOpenCodeTrust={settleOpenCodeTrust} />
    </>
  );
}
