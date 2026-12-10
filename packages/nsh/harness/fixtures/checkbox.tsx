import { signal, Text, View } from "nsh";

import { Checkbox } from "../../src/ui/checkbox";
import { checkboxStates } from "../../src/ui/checkbox.states";
import type { CheckboxState } from "../../src/ui/checkbox.states";
import { probe } from "../probe";

function Labelled(props: { state: CheckboxState }) {
  const checked = signal(props.state.checked);
  return (
    <View class="flex-row items-center gap-2">
      <Checkbox
        testID={props.state.id}
        checked={checked()}
        onChange={(next) => {
          checked.set(next);
          probe(`${props.state.id}:${next ? "on" : "off"}`)();
        }}
        indeterminate={props.state.indeterminate}
        disabled={props.state.disabled}
        ariaLabel={props.state.label}
      />
      <Text testID={`${props.state.id}-label`} class="text-[13.5px] leading-[20px] text-foreground">
        {props.state.label}
      </Text>
    </View>
  );
}

function InClickableParent() {
  const on = signal(false);
  return (
    <View
      testID="parent"
      role="button"
      onPress={() => {
        probe("parent")();
        on.set(!on());
      }}
      class="flex-row items-center gap-2"
    >
      <Checkbox testID="nested" checked={on()} onChange={(next) => on.set(next)} ariaLabel="Draft" />
      <Text testID="nested-label" class="text-[13.5px] leading-[20px] text-foreground">Draft</Text>
    </View>
  );
}

export function CheckboxFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 p-4 bg-background text-foreground antialiased">
      {checkboxStates.map((state) => (
        <Labelled state={state} />
      ))}
      <InClickableParent />
    </View>
  );
}
