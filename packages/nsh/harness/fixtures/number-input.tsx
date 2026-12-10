import { signal, Text, View } from "nsh";

import { NumberInput } from "../../src/ui/number-input/number-input";
import { numberInputMobileStates, numberInputStates } from "../../src/ui/number-input/number-input.states";
import type { NumberInputState } from "../../src/ui/number-input/number-input.states";
import { probe } from "../probe";

function Column(props: { states: NumberInputState[]; mobile?: boolean }) {
  return (
    <View testID="fixture" class="self-start w-40 gap-3 p-4 bg-background text-foreground">
      {props.states.map((state) => {
        const value = signal<number | null>(state.value);
        return (
          <NumberInput
            testID={state.id}
            label={state.label}
            mobile={props.mobile}
            value={value()}
            min={state.min}
            max={state.max}
            step={state.step}
            disabled={state.disabled}
            placeholder={state.placeholder}
            onClear={state.clearable ? () => value.set(null) : undefined}
            onValueChange={(next) => {
              value.set(next);
              probe(`commit:${state.id}:${next}`)();
            }}
          />
        );
      })}
    </View>
  );
}

export function NumberInputFixture() {
  return <Column states={numberInputStates} />;
}

export function NumberInputMobileFixture() {
  return <Column states={numberInputMobileStates} mobile />;
}

function Held(props: { id: string; label: string; value: number; min: number; max: number; step: number; defer?: boolean }) {
  const value = signal(props.value);
  let last = props.value;
  return (
    <View testID={props.id} class="gap-1">
      <NumberInput
        label={props.label}
        value={value()}
        min={props.min}
        max={props.max}
        step={props.step}
        deferExternalValueWhileFocused={props.defer}
        onValueChange={(next) => {
          last = next;
          probe(`commit:${props.id}:${next}`)();
        }}
      />
      <View role="button" accessibilityLabel={`Rerender ${props.label} with the last commit`} onPress={() => value.set(last)}>
        <Text>sync</Text>
      </View>
      <View role="button" accessibilityLabel={`Rerender ${props.label} with ${props.value}`} onPress={() => value.set(props.value)}>
        <Text>reset</Text>
      </View>
    </View>
  );
}

export function NumberInputBehaviorFixture() {
  return (
    <View testID="fixture" class="self-start w-40 gap-3 p-4 bg-background text-foreground">
      <Held id="held" label="Held" value={100} min={0} max={200} step={5} />
      <Held id="floor" label="Floor" value={100} min={50} max={200} step={5} />
      <Held id="deferred" label="Deferred" value={40} min={1} max={100} step={1} defer />
      <View class="h-8" />
    </View>
  );
}
