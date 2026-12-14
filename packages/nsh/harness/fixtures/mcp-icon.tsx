import { View } from "nsh";

import { McpIcon } from "../../src/ui/mcp-icon";
import { mcpIconStates } from "../../src/ui/mcp-icon.states";

export function McpIconFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mcpIconStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <McpIcon testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
