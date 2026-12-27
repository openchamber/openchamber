import { cleanup, effect, signal } from "nsh";

import { useMachineUpdateConfirm } from "@/lib/locations/machine-update";
import { getUrlScheme } from "@/lib/url";
import { getOpenCodeTrustSnapshot, settleOpenCodeTrust, subscribeOpenCodeTrust } from "@/lib/opencodeTrust";
import {
  answerOperatorChildrenDoneQuestion,
  getOperatorChildrenDoneQuestion,
  subscribeOperatorChildrenDoneQuestion,
} from "@/sync/operator-children-done";

import {
  getAppLinkConfirmationSnapshot, settleAppLinkConfirmation, subscribeAppLinkConfirmation,
} from "../../state/app-link-confirmation";
import { select } from "../../state/bind";
import { AppLinkConfirmDialog } from "../../ui/app-link-confirm-dialog";
import { MachineUpdateConfirmDialog } from "../../ui/machine-update-action";
import { OpenCodeTrustDialog } from "../../ui/open-code-trust-dialog";
import { OperatorChildrenDoneDialog } from "../../ui/operator-children-done-dialog";

export function AppQuestions() {
  const done = signal(getOperatorChildrenDoneQuestion());
  const trust = signal(getOpenCodeTrustSnapshot());
  const appLink = signal(getAppLinkConfirmationSnapshot());
  const pendingUpdate = select(useMachineUpdateConfirm, (state) => state.pending);
  cleanup(subscribeOperatorChildrenDoneQuestion(() => done.set(getOperatorChildrenDoneQuestion())));
  cleanup(subscribeOpenCodeTrust(() => trust.set(getOpenCodeTrustSnapshot())));
  cleanup(subscribeAppLinkConfirmation(() => appLink.set(getAppLinkConfirmationSnapshot())));
  return (
    <>
      <AppLinkConfirmDialog testID="app-link-confirm" request={appLink()} scheme={getUrlScheme(appLink()?.url ?? "")} settleAppLinkConfirmation={settleAppLinkConfirmation} />
      <OperatorChildrenDoneDialog question={done()} answerOperatorChildrenDoneQuestion={answerOperatorChildrenDoneQuestion} />
      <OpenCodeTrustDialog testID="open-code-trust" request={trust()} settleOpenCodeTrust={settleOpenCodeTrust} />
      <MachineUpdateConfirmDialog testID="machine-update-confirm" pending={pendingUpdate()} onClose={() => useMachineUpdateConfirm.setState({ pending: null })} />
    </>
  );
}
