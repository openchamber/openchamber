import { Text, View } from "nsh";

import { getToolIcon } from "../../src/ui/tool-presentation";
import { toolPresentationStates } from "../../src/ui/tool-presentation.states";

export function ToolPresentationFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground antialiased">
      {toolPresentationStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row items-center gap-2 text-muted-foreground">
          {getToolIcon(state.tool, state.presentation ?? null, undefined, state.id)}
          <Text class="text-[12.5px] leading-[18px]">{state.tool}</Text>
        </View>
      ))}
    </View>
  );
}
