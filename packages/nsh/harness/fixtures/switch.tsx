import { signal, View } from "nsh";

import { Switch } from "../../src/ui/switch";
import { switchRows, switchRtlRow } from "../../src/ui/switch.states";
import { probe } from "../probe";

export function SwitchFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 p-4 bg-background text-foreground">
      {[...switchRows, switchRtlRow].map((row) => (
        <View class="flex-row items-center gap-4" style={row === switchRtlRow ? { direction: "rtl" } : undefined}>
          {row.map((state) => {
            const checked = signal(state.checked);
            return (
              <Switch
                testID={state.id}
                checked={checked()}
                disabled={state.disabled}
                loading={state.loading}
                size={state.size}
                label={state.label}
                onChange={(next) => {
                  probe(`change:${state.id}:${next}`)();
                  checked.set(next);
                }}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
}
