import { View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { ToolScrollableTextOutput } from "../../src/ui/tool-scrollable-text-output";
import { toolScrollableTextOutputStates } from "../../src/ui/tool-scrollable-text-output.states";
import { probe } from "../probe";

export function ToolScrollableTextOutputFixture() {
  useUIStore.setState({ toolJsonViewMode: "summary" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {toolScrollableTextOutputStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ToolScrollableTextOutput testID={id} {...props} onShowPopup={(content) => probe(`${id}:popup:${content.language ?? ""}:${content.content}`)()} />
        </View>
      ))}
    </View>
  );
}
