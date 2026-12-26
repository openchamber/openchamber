import { PageRoot } from "../../web/page/page-root";
import { ChatColumn } from "./ChatColumn";
import type { ChatColumnProps } from "./ChatColumn";
import { createNativeChatData } from "./native-chat-data";

export type { ChatColumnProps as ChatScreenProps, ChatComposerInput } from "./ChatColumn";

export function ChatScreen(props: ChatColumnProps) {
  const data = createNativeChatData();
  return (
    <PageRoot surface="chat">{() => (
      <ChatColumn
        data={data}
        sessionId={props.sessionId}
        directory={props.directory}
        active={props.active}
        openSession={props.openSession}
        onAutoOpenDraft={props.onAutoOpenDraft}
        onFirstTranscriptFrame={props.onFirstTranscriptFrame}
        registerParentSessionBack={props.registerParentSessionBack}
        renderComposer={props.renderComposer}
        testID={props.testID}
      />
    )}</PageRoot>
  );
}
