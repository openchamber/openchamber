import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo, track } from "../state/bind";
import { ChatContainer } from "./chat-container";
import { ChatErrorBoundary } from "./chat-error-boundary";

export type ChatViewProps = {
  active?: boolean;
  readOnly?: boolean;
  pinnedSession?: { sessionId: string; directory: string | null };
  registerParentSessionBack?: (handler: (() => void) | null) => void;
};

export function ChatView(props: ChatViewProps) {
  const sessionId = memo(() => {
    const pinned = props.pinnedSession;
    return pinned ? pinned.sessionId : track(useSessionUIStore).currentSessionId ?? undefined;
  });

  return (
    <ChatErrorBoundary sessionId={sessionId()}>
      <ChatContainer
        active={props.active ?? true}
        readOnly={props.readOnly ?? false}
        pinnedSession={props.pinnedSession}
        registerParentSessionBack={props.registerParentSessionBack}
      />
    </ChatErrorBoundary>
  );
}
