import { host, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { SessionGoalAuditTimeoutField, SessionGoalCheckerField, SessionGoalMaxTurnsField } from "../../src/ui/session-goal-checker-field";
import { sessionGoalFieldStates } from "../../src/ui/session-goal-checker-field.states";
import { probe } from "../probe";

export function SessionGoalCheckerFieldFixture() {
  const behavior = host.params.behavior === "true";
  if (behavior) useUIStore.setState({ sessionGoalChecker: "classifier", sessionGoalMaxAutoTurns: 12 });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionGoalFieldStates.filter((state) => behavior || !state.behaviorOnly).map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {state.field === "checker" ? (
            <SessionGoalCheckerField
              testID={state.id}
              disabled={state.disabled}
              jevAvailable={state.jevAvailable}
              openClassificationProviders={probe(`${state.id}:providers`)}
            />
          ) : (
            <SessionGoalMaxTurnsField testID={state.id} disabled={state.disabled} />
          )}
        </View>
      ))}
      {host.params.timeout === "true" ? <SessionGoalAuditTimeoutField testID="goal-audit-timeout" /> : null}
    </View>
  );
}
