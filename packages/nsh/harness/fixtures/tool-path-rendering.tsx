import { View } from "nsh";

import { renderAnimatedPathWithIcon, renderPathLikeGitChanges, TOOL_ROW_DESCRIPTION_CLASS } from "../../src/ui/tool-path-rendering";
import { toolPathRenderingStates } from "../../src/ui/tool-path-rendering.states";

export function ToolPathRenderingFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {toolPathRenderingStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row items-center" style={{ width: state.width, direction: state.direction }}>
          {state.kind === "git"
            ? renderPathLikeGitChanges(state.path, state.grow, state.id)
            : renderAnimatedPathWithIcon(state.path, state.animate, state.grow, state.showFileIcons, TOOL_ROW_DESCRIPTION_CLASS, state.id)}
        </View>
      ))}
    </View>
  );
}
