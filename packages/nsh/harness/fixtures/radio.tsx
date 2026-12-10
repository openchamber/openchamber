import { signal, View } from "nsh";

import { Radio } from "../../src/ui/radio";
import { radioStates } from "../../src/ui/radio.states";
import { probe } from "../probe";

export function RadioFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-center gap-4 p-4 bg-background text-foreground">
      {radioStates.map((state) => {
        const checked = signal(state.checked);
        const record = probe(`change:${state.id}`);
        return (
          <Radio
            testID={state.id}
            checked={checked()}
            disabled={state.disabled}
            accessibilityLabel={state.label}
            onChange={() => {
              record();
              checked.set(true);
            }}
          />
        );
      })}
    </View>
  );
}
