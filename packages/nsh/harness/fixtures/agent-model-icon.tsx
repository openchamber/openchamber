import { colorScheme, token, View } from "nsh";

import { AgentModelIcon } from "../../src/ui/agent-model-icon";
import { agentModelIconStates } from "../../src/ui/agent-model-icon.states";

export function AgentModelIconFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {agentModelIconStates.map(({ id, width, direction, props, colorToken }) => (
        <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
          <AgentModelIcon
            testID={id}
            agentName={props.agentName}
            agentColor={colorToken ? token(colorToken[colorScheme()]) : props.agentColor}
          />
        </View>
      ))}
    </View>
  );
}
