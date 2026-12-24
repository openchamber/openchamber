import { host, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { JsonToolOutput } from "../../src/ui/json-tool-output";
import { jsonToolOutputStates } from "../../src/ui/json-tool-output.states";
import { tryParseJsonOutput } from "../../src/ui/tool-renderers";

const LONG_OUTPUT = JSON.stringify(Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`run${index + 1}`, "passed"])));

export function JsonToolOutputFixture() {
  useUIStore.setState({ toolJsonViewMode: "summary" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {jsonToolOutputStates.map(({ id, width, direction, renderedOutput }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <JsonToolOutput testID={id} jsonResult={tryParseJsonOutput(renderedOutput)} renderedOutput={renderedOutput} />
        </View>
      ))}
      {host.params.long === "true" ? (
        <View testID="json-tool-output-long-frame" style={{ width: 420 }}>
          <JsonToolOutput testID="json-tool-output-long" jsonResult={tryParseJsonOutput(LONG_OUTPUT)} renderedOutput={LONG_OUTPUT} />
        </View>
      ) : null}
    </View>
  );
}
