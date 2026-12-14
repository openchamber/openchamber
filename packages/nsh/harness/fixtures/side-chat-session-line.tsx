import { View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { SideChatSessionLine } from "../../src/ui/side-chat-session-line";
import { sideChatSessionLineProviders, sideChatSessionLineStates } from "../../src/ui/side-chat-session-line.states";

export function SideChatSessionLineFixture() {
  useGlobalSessionsStore.setState({ entityById: new Map(sideChatSessionLineStates.map(({ session }) => [session.id, session])) });
  useConfigStore.setState({ providers: sideChatSessionLineProviders });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sideChatSessionLineStates.map(({ id, width, direction, session, projectLabel }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SideChatSessionLine
            testID={id}
            sessionId={session.id}
            directory={session.directory}
            place={{ openDirectory: session.directory, projectLabel, branchLabel: null }}
          />
        </View>
      ))}
    </View>
  );
}
