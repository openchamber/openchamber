import { View } from "nsh";

import { renderGlobOutput, renderGrepOutput, renderWebSearchOutput } from "../../src/ui/tool-renderers";
import { toolRenderersStates } from "../../src/ui/tool-renderers.states";
import type { ToolRenderersState } from "../../src/ui/tool-renderers.states";

const render = (state: ToolRenderersState) => {
  const options = { unstyled: state.unstyled, testID: state.id };
  if (state.kind === "websearch") return renderWebSearchOutput(state.output, { ...options, parsed: state.parsed });
  return state.kind === "grep" ? renderGrepOutput(state.output, state.isMobile, options) : renderGlobOutput(state.output, state.isMobile, options);
};

export function ToolRenderersFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {toolRenderersStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {render(state)}
        </View>
      ))}
    </View>
  );
}
