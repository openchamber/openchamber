import { View } from "nsh";

import { Button } from "../../src/ui/button";
import { buttonRows } from "../../src/ui/button.states";
import { probe } from "../probe";

export function ButtonFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 p-4 bg-background text-foreground">
      {buttonRows.map((row) => (
        <View class="flex-row items-center gap-2">
          {row.map((state) => (
            <Button
              testID={state.id}
              variant={state.variant}
              size={state.size}
              disabled={state.disabled}
              pressed={state.pressed}
              onPress={probe(`press:${state.id}`)}
              label={state.label}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
