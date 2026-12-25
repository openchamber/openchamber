import type { Accessor } from "nsh";

import type { Session } from "@/lib/opencode/model";

import { pendingPermissions } from "../../chat/contracts/permission";
import type { TranscriptStore } from "../../stores/transcript";
import { createAssistantStatus } from "./assistant-status";
import type { ChatData } from "./chat-data";
import { TurnFailureNotice } from "./turn-failure-notice";

export function createTurnState(input: {
  data: ChatData;
  transcript: TranscriptStore;
  sessionId: () => string | null;
  directory: () => string | null;
  loaded: Accessor<boolean>;
  working: Accessor<boolean>;
  record: () => Session | undefined;
}) {
  const { data, transcript, working, record } = input;
  const status = createAssistantStatus({
    sessionId: input.sessionId,
    directory: input.directory,
    working,
    messages: transcript.messages,
    permissions: () => pendingPermissions().items,
    sessionModel: () => {
      const model = record()?.model;
      return model ? { providerId: model.providerID, modelId: model.id } : null;
    },
  });
  const failure = () => (
    <TurnFailureNotice
      transcript={transcript}
      sessionId={input.loaded() && !data.opened().cacheOnly ? input.sessionId() : null}
      directory={input.directory()}
      working={working()}
      outcome={record()?.outcome}
      readAgain={data.readAgain}
    />
  );
  return { status, failure };
}
