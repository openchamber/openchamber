import { host, platform, signal, View } from "nsh";

import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";
import { useUIStore } from "@/stores/useUIStore";

import { SessionGoalButton, SessionGoalObjectiveCounter } from "../../src/ui/session-goal-button";
import {
  SESSION_GOAL_FOOTER_ICON_BUTTON_CLASS,
  SESSION_GOAL_ICON_SIZE_CLASS,
  sessionGoalButtonStates,
} from "../../src/ui/session-goal-button.states";
import { probe } from "../probe";

const ACTIVE_GOAL: SessionGoalPayload = {
  id: "goal_1",
  objective: "Ship the reconnect fix",
  objectiveFile: false,
  status: "active",
  tokenBudget: null,
  tokensUsed: 0,
  turnsUsed: 0,
  statusReason: "",
  evaluationProviderID: "",
  evaluationModelID: "",
  lastAccountedMessageID: "",
  createdAt: 0,
  updatedAt: 0,
};

export function SessionGoalButtonFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  useUIStore.setState({ sessionGoalEnabled: true });
  const armed = signal(host.params.armed !== "false");
  const withGoal = host.params.goal === "active";
  const goalCheckAvailable = host.params.noSmallModel !== "true";

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionGoalButtonStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="flex-row items-center">
            {state.kind === "button" ? (
              <SessionGoalButton
                testID={`${state.id}-button`}
                sessionId={state.sessionId}
                draftOpen={state.draftOpen}
                withTooltip={state.withTooltip}
                footerIconButtonClass={SESSION_GOAL_FOOTER_ICON_BUTTON_CLASS}
                iconSizeClass={SESSION_GOAL_ICON_SIZE_CLASS}
                goal={withGoal ? ACTIVE_GOAL : null}
                goalCheckAvailable={goalCheckAvailable}
                armed={armed()}
                onArmedChange={(next) => {
                  probe(`${state.id}:armed:${next}`)();
                  armed.set(next);
                }}
              />
            ) : (
              <SessionGoalObjectiveCounter testID={`${state.id}-counter`} length={state.length} armed={armed()} />
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
