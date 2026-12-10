import { View } from "nsh";

import { Textarea } from "../../src/ui/textarea";
import { TEXTAREA_WIDTH, textareaStates } from "../../src/ui/textarea.states";
import { probe } from "../probe";

export function TextareaFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 p-4 bg-background text-foreground antialiased" style={{ width: TEXTAREA_WIDTH + 32 }}>
      {textareaStates.map((state) => (
        <Textarea
          testID={state.id}
          defaultValue={state.value}
          placeholder={state.placeholder}
          disabled={state.disabled}
          hasError={state.invalid}
          simple={state.simple}
          accessibilityLabel={state.label}
          onChange={(value) => probe(`change:${state.id}:${value}`)()}
        />
      ))}
    </View>
  );
}
