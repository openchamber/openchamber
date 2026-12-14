import { host, View } from "nsh";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { WaitingAnswersSection } from "../../src/ui/waiting-answers-list";
import { WAITING_PAGES, WAITING_SESSION_ID, WAITING_SESSION_TITLE, waitingAnswersFrames } from "../../src/ui/waiting-answers-list.states";
import { probe } from "../probe";

export function WaitingAnswersListFixture() {
  const session = useGlobalSessionsStore.getState().entityById.get(WAITING_SESSION_ID);
  if (!session) {
    useGlobalSessionsStore.setState({
      entityById: new Map(useGlobalSessionsStore.getState().entityById).set(WAITING_SESSION_ID, {
        id: WAITING_SESSION_ID,
        projectID: "project",
        directory: "/repo",
        title: WAITING_SESSION_TITLE,
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1, updated: 1 },
      }),
    });
  }
  const turnedOff = host.params.turnedOff === "true";
  const empty = host.params.empty === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {waitingAnswersFrames.map((frame) => (
        <View testID={`${frame.id}-frame`} style={{ width: frame.width, direction: frame.direction }}>
          <WaitingAnswersSection
            testID={frame.id}
            pages={empty ? [] : WAITING_PAGES}
            turnedOff={turnedOff}
            reload={probe(`${frame.id}:reload`)}
            onOpenSession={(sessionId) => probe(`${frame.id}:open:${sessionId}`)()}
          />
        </View>
      ))}
    </View>
  );
}
