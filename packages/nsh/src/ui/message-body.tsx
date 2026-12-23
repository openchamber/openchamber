import type { JSX } from "nsh";

import type { MessageBodyProps as ReactProps, MessageExtraAction as ReactExtraAction } from "@/components/chat/message/body/messageBodyProps";

import { formatMessageTimestamp } from "../lib/timeFormat";
import { AssistantMessageBody } from "./assistant-message-body";
import { UserMessageBody } from "./body-user-message-body";

export type MessageExtraAction = Omit<ReactExtraAction, "icon"> & { icon: JSX.Element };

type UserBody = Parameters<typeof UserMessageBody>[0];
type AssistantBody = Parameters<typeof AssistantMessageBody>[0];
type UserFields = "parts" | "isPending" | "messageCreatedAt" | "isMobile" | "alwaysShowActions" | "hasTouchInput" | "hasTextContent" | "onCopyMessage" | "copiedMessage" | "onSaveAsSnippet" | "onSelectMessages" | "onShowPopup" | "agentMention" | "onRevert" | "onFork" | "contextPinned" | "contextPinPending" | "onToggleContextPin" | "userMessagePart" | "extraActions" | "promptOrigin";

export type MessageBodyProps = Omit<ReactProps, "extraActions" | "onRevert"> & {
  onRevert?: UserBody["onRevert"];
  extraActions?: MessageExtraAction[];
  userBody?: Omit<UserBody, UserFields>;
  assistantBody?: Omit<AssistantBody, keyof ReactProps>;
};

export function MessageBody(props: MessageBodyProps) {
  return () => props.isUser ? (
    <UserMessageBody
      formatTimestampForDisplay={formatMessageTimestamp}
      {...props.userBody}
      parts={props.parts}
      isPending={props.isPending}
      messageCreatedAt={props.messageCreatedAt}
      isMobile={props.isMobile}
      alwaysShowActions={props.alwaysShowActions}
      hasTouchInput={props.hasTouchInput}
      hasTextContent={props.hasTextContent}
      onCopyMessage={props.onCopyMessage}
      copiedMessage={props.copiedMessage}
      onSaveAsSnippet={props.onSaveAsSnippet}
      onSelectMessages={props.onSelectMessages}
      onShowPopup={props.onShowPopup}
      agentMention={props.agentMention}
      onRevert={props.onRevert}
      onFork={props.onFork}
      contextPinned={props.contextPinned}
      contextPinPending={props.contextPinPending}
      onToggleContextPin={props.onToggleContextPin}
      userMessagePart={props.userMessagePart}
      extraActions={props.extraActions}
      promptOrigin={props.promptOrigin}
    />
  ) : <AssistantMessageBody {...props} onRevert={undefined} {...props.assistantBody} />;
}

export default MessageBody;
