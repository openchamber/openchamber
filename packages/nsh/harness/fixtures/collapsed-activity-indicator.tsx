import { View } from "nsh";

import { CollapsedActivityIndicator, CollapsedSessionActivityIndicator } from "../../src/ui/collapsed-activity-indicator";
import { collapsedActivityIndicatorStates, collapsedSessionActivityStates } from "../../src/ui/collapsed-activity-indicator.states";

export function CollapsedActivityIndicatorFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {collapsedActivityIndicatorStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row items-center" style={{ width: state.width, direction: state.direction }}>
          <CollapsedActivityIndicator testID={state.id} state={state.state} />
        </View>
      ))}
      {collapsedSessionActivityStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row items-center" style={{ width: 120 }}>
          <CollapsedSessionActivityIndicator testID={state.id} nodes={state.nodes} blockingSessionIds={state.blockingSessionIds} state={state.resolved} />
        </View>
      ))}
      <View testID="collapsed-activity-indicator-none-frame" class="flex-row items-center" style={{ width: 120 }}>
        <CollapsedSessionActivityIndicator testID="collapsed-activity-indicator-none" nodes={[]} state={null} />
      </View>
    </View>
  );
}
