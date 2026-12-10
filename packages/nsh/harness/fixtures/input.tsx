import { signal, View } from "nsh";

import { Input } from "../../src/ui/input/input";
import { inputStates } from "../../src/ui/input/input.states";
import { probe } from "../probe";

export function InputFixture() {
  return (
    <View testID="fixture" class="self-start w-80 gap-3 p-4 bg-background text-foreground">
      {inputStates.map((state) => {
        const value = signal(state.value ?? "");
        const changed = probe(`change:${state.id}`);
        return (
          <Input
            testID={state.id}
            label={state.label}
            size={state.size}
            value={value()}
            placeholder={state.placeholder}
            disabled={state.disabled}
            invalid={state.invalid}
            onChange={(next) => {
              value.set(next);
              changed();
            }}
            onSubmit={probe(`submit:${state.id}`)}
          />
        );
      })}
    </View>
  );
}
