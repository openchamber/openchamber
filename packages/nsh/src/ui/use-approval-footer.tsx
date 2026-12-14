import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";
import type { RenderEntry } from "@/components/chat/timeline/types";
import type { JSX } from "nsh";

import { approvalFooterInputs } from "./approval-footer-inputs";
import { PendingWorkflowApprovals } from "./pending-workflow-approvals";

export function useApprovalFooter(
  sessionKey: string,
  directory: string | undefined,
  baseDisplayMessages: ChatMessageEntry[],
  trailingStreamingEntry: RenderEntry | undefined,
  listFooter: JSX.Element,
): JSX.Element {
  return (
    <>
      <PendingWorkflowApprovals {...approvalFooterInputs(sessionKey, directory, baseDisplayMessages, trailingStreamingEntry)} />
      {listFooter}
    </>
  );
}
