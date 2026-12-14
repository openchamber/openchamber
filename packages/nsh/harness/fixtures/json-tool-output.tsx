import { View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { JsonToolOutput } from "../../src/ui/json-tool-output";
import { jsonToolOutputStates } from "../../src/ui/json-tool-output.states";
import { tryParseJsonOutput } from "../../src/ui/tool-renderers";

export function JsonToolOutputFixture() {
  useUIStore.setState({ toolJsonViewMode: "summary" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {jsonToolOutputStates.map(({ id, width, direction, renderedOutput }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <JsonToolOutput testID={id} jsonResult={tryParseJsonOutput(renderedOutput)} renderedOutput={renderedOutput} />
        </View>
      ))}
    </View>
  );
}
