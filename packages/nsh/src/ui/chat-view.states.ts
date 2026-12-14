import type { ChatViewProps } from "./chat-view";

export const chatViewDirectory = "/fixture/chat-view";
export const chatViewCurrentSession = "ses_chat_view_current";
export const chatViewFailedSession = "ses_pinned_chat_view_with_a_long_session_identifier_for_an_independent_chat_column";
export const chatViewSwitchID = "chat-view-switch";
export const chatViewRecoveredID = "chat-view-recovered";
export const chatViewSwitchLabel = "chat.toast.shareAnswer.openSession";

const missingSession = { sessionId: "ses_chat_view_unresolved", directory: null };

export function failedChatViewPin(): NonNullable<ChatViewProps["pinnedSession"]> {
  return {
    sessionId: chatViewFailedSession,
    get directory(): never {
      throw new Error("The pinned chat could not read its directory.");
    },
  };
}

export const recoveredChatViewPin = { sessionId: "ses_chat_view_recovered", directory: null };

export type ChatViewState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: Omit<ChatViewProps, "registerParentSessionBack">;
};

export const chatViewErrorState: ChatViewState = {
  id: "chat-view-error",
  width: 480,
  height: 800,
  direction: "rtl",
  props: { pinnedSession: failedChatViewPin() },
};

export const chatViewColumnStates: readonly ChatViewState[] = [
  { id: "chat-view-empty", width: 480, height: 192, direction: "ltr", props: { pinnedSession: missingSession } },
  { id: "chat-view-loading-read-only", width: 544, height: 208, direction: "ltr", props: { active: false, readOnly: true } },
  { id: "chat-view-narrow", width: 216, height: 192, direction: "ltr", props: { pinnedSession: missingSession } },
  { id: "chat-view-rtl", width: 480, height: 144, direction: "rtl", props: { pinnedSession: missingSession } },
];

export const chatViewStates = [chatViewErrorState, ...chatViewColumnStates];
