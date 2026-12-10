import { View } from "nsh";
import { ContextUsageDisplay } from "../../src/ui/context-usage-display/context-usage-display";
import { usageStates } from "../../src/ui/context-usage-display/context-usage.states";
import { probe } from "../probe";

const fields = { usedTokens: "Used tokens", contextLimit: "Context limit", outputLimit: "Output limit", cost: "Cost", usage: "Usage" };

export function ContextUsageDisplayFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 p-4 bg-background text-foreground">
      {usageStates.map(state => <ContextUsageDisplay {...state} testID={state.id} contextLimit={100000} cost={0.25}
        onClick={state.id === "pressed" ? probe("toggle") : undefined}
        strings={{
          label: "Context usage", title: "Context Usage", close: "Close",
          compacted: "Context compacted. Usage updates after the next response.",
          field: name => fields[name], tooltip: (name, value) => `${fields[name]}: ${value}`,
          money: value => `$${value.toFixed(2)}`,
        }} />)}
    </View>
  );
}
