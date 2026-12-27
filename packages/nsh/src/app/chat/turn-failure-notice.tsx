import { showOpenCodeStatus } from "@/lib/openCodeStatus";
import type { SessionOutcome } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";

import { lastMessageState, storedFailure } from "../../chat/turn-failure";
import { memo, select } from "../../state/bind";
import type { TranscriptStore } from "../../stores/transcript";
import { SessionErrorNotice } from "../../ui/session-error-notice";

export function TurnFailureNotice(props: {
  transcript: TranscriptStore;
  sessionId: string | null;
  directory: string | null;
  working: boolean;
  outcome: SessionOutcome | undefined;
  readAgain: (sessionId: string) => Promise<void>;
}) {
  const chatWidth = select(useUIStore, (state) => state.chatWidth);
  const last = memo(() => lastMessageState(
    props.transcript.messages().findLast(({ role }) => role === "user" || role === "assistant"),
  ), (a, b) => a?.role === b?.role && a?.timestamp === b?.timestamp && a?.hasError === b?.hasError);
  return (
    <SessionErrorNotice
      testID="chat-session-error"
      sessionId={props.sessionId ?? ""}
      directory={props.directory ?? undefined}
      status={{ type: props.working ? "busy" : "idle" }}
      chatWidth={chatWidth()}
      lastMessage={last()}
      storedFailure={storedFailure(props.transcript.messages(), props.outcome)}
      diagnosticDialogAvailable
      onShowOpenCodeStatus={showOpenCodeStatus}
      refetchSessionMessages={props.readAgain}
    />
  );
}
