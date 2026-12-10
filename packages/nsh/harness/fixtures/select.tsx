import { View } from "nsh";

import { Select } from "../../src/ui/select";
import { selectOptions, selectStates } from "../../src/ui/select.states";
import { probe } from "../probe";

export function SelectFixture() {
  return (
    <View testID="fixture" class="self-start w-[320px] h-[420px] items-start gap-3 p-4 bg-background text-foreground">
      {selectStates.map((state) => (
        <Select
          testID={state.id}
          options={selectOptions}
          defaultValue={state.value}
          placeholder={state.placeholder}
          label={state.label}
          disabled={state.disabled}
          invalid={state.invalid}
          open={state.open ? true : undefined}
          onValueChange={(value) => probe(`change:${state.id}:${value}`)()}
          onOpenChange={(open) => probe(`open:${state.id}:${open}`)()}
          triggerClass="w-56"
        />
      ))}
    </View>
  );
}
