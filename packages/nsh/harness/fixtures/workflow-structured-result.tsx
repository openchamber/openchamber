import { host, platform, View } from "nsh";

import { WorkflowStructuredResult } from "../../src/ui/workflow-structured-result";
import { workflowStructuredResultStates } from "../../src/ui/workflow-structured-result.states";
import { probe } from "../probe";

export function WorkflowStructuredResultFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground">
      {workflowStructuredResultStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <WorkflowStructuredResult testID={state.id} node={state.node} narrow={state.narrow} />
        </View>
      ))}
    </View>
  );
}
