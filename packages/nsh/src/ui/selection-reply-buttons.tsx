import type { Accessor } from "nsh";

import type { SelectionQuickReply } from "@/lib/selectionQuickReplies";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";
import { SelectionApprovalButton, type SelectionApprovalButtonProps } from "./selection-approval-button";

const MOBILE_LABELED_REPLIES = 2;

export function useSelectionReplies(quotable: Accessor<boolean>) {
  const replies = select(useUIStore, (state) => state.selectionQuickReplies);
  return () => (quotable() ? replies().filter((reply) => reply.prompt.trim()) : []);
}

export function SelectionReplyButtons(props: Omit<SelectionApprovalButtonProps, "reply" | "labeled" | "class"> & {
  replies: readonly SelectionQuickReply[];
}) {
  const labeled = () => props.replies.length <= MOBILE_LABELED_REPLIES;
  return () => props.replies.map((reply, index) => (
    <SelectionApprovalButton
      testID={props.testID && index > 0 ? `${props.testID}-${index}` : props.testID}
      reply={reply}
      labeled={labeled()}
      mobile={props.mobile}
      class={props.mobile ? (labeled() ? "flex-[1_1_40%]" : "flex-1") : undefined}
      getSelection={props.getSelection}
      onSuccess={props.onSuccess}
      getScope={props.getScope}
      addDraft={props.addDraft}
      focusInput={props.focusInput}
      holdPress={props.holdPress}
    />
  ));
}
