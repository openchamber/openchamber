import { View } from "nsh";

import { StatusRow } from "../../src/ui/status-row";
import { statusRowStates } from "../../src/ui/status-row.states";
import { probe } from "../probe";

export function StatusRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {statusRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <StatusRow
            testID={state.id}
            isWorking={state.isWorking}
            status={state.status}
            isGenericStatus={state.isGenericStatus}
            isWaitingForPermission={state.isWaitingForPermission}
            abortActive={state.abortActive}
            retryInfo={state.retryInfo}
            agentName="build"
            modelName="Claude Sonnet"
            providerId="anthropic"
            onBackground={state.background ? probe(`${state.id}:background`) : undefined}
            sessionId="ses_status"
          />
        </View>
      ))}
    </View>
  );
}
