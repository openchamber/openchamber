import { View } from "nsh";

import { DropdownTrigger } from "../../src/ui/dropdown-trigger/dropdown-trigger";
import { dropdownTriggerStates } from "../../src/ui/dropdown-trigger/dropdown-trigger.states";
import { probe } from "../probe";

export function DropdownTriggerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 p-4 bg-background text-foreground antialiased">
      {dropdownTriggerStates.map((state) => (
        <DropdownTrigger
          testID={state.id}
          label={state.label}
          size={state.size}
          inline={state.inline}
          expanded={state.open}
          invalid={state.invalid}
          disabled={state.disabled}
          onPress={probe(`press:${state.id}`)}
        />
      ))}
    </View>
  );
}
