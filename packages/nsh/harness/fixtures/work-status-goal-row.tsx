import { host, View } from "nsh";

import { Toaster } from "../../src/ui/sonner";
import { WorkStatusGoalRow } from "../../src/ui/work-status-goal-row";
import { GOAL_DIRECTORY, workStatusGoalRowStates } from "../../src/ui/work-status-goal-row.states";
import { probe } from "../probe";

export function WorkStatusGoalRowFixture() {
  const fail = host.params.update === "fail";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {workStatusGoalRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <WorkStatusGoalRow
            testID={state.id}
            sessionId={state.id}
            directory={GOAL_DIRECTORY}
            sessionGoal={{ goal: state.goal, enabled: true }}
            onSetGoalStatus={async (sessionId, directory, status) => {
              probe(`${sessionId}:status:${status}:${directory ?? ""}`)();
              if (fail) throw new Error("offline");
            }}
          />
        </View>
      ))}
      {fail ? <Toaster /> : null}
    </View>
  );
}
