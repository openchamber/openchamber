import { View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { WorkStatusPresence } from "../../src/ui/work-status-presence";
import { WorkStatusPinnedSection } from "../../src/ui/work-status-pinned-section";
import { fetchPinnedMessage, workStatusPinnedSectionStates } from "../../src/ui/work-status-pinned-section.states";
import { probe } from "../probe";

export function WorkStatusPinnedSectionFixture() {
  const globals = workStatusPinnedSectionStates.filter((state) => state.source === "global").map((state) => state.session);
  opencodeClient.getSessionMessage = async (sessionId, messageID) => {
    probe(`getSessionMessage:${sessionId}:${messageID}`)();
    return fetchPinnedMessage(sessionId, messageID);
  };
  useGlobalSessionsStore.setState({ entityById: new Map(globals.map((session) => [session.id, session])) });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workStatusPinnedSectionStates.map(({ id, width, direction, props, source, session, parts, inFlight, unpinFails }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WorkStatusPresence.Provider value={(key, present) => probe(`${id}:presence:${key}:${String(present)}`)()}><WorkStatusPinnedSection
            testID={id}
            {...props}
            directorySession={source === "directory" ? session : undefined}
            parts={parts}
            messageFocusInFlightId={inFlight ?? null}
            requestMessageFocus={(_sessionId, messageId) => probe(`${id}:requestMessageFocus:${messageId}`)()}
            setContextObligatoryMessage={async (_sessionId, _directory, message, pinned) => {
              probe(`${id}:setContextObligatoryMessage:${message.id}:${String(pinned)}`)();
              if (unpinFails) throw new Error("unpin failed");
            }}
            leaveWorkStatus={probe(`${id}:leaveWorkStatus`)}
          /></WorkStatusPresence.Provider>
        </View>
      ))}
    </View>
  );
}
