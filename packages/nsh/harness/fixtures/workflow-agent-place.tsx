import { View } from "nsh";

import { WorkflowAgentPlace } from "../../src/ui/workflow-agent-place";
import { workflowAgentPlaceStates } from "../../src/ui/workflow-agent-place.states";

export function WorkflowAgentPlaceFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workflowAgentPlaceStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }}>
          <WorkflowAgentPlace testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
