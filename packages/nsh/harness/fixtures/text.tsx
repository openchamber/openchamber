import { host, View } from "nsh";

import { Text } from "../../src/ui/text";
import { textStates } from "../../src/ui/text.states";

export function TextFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 p-4 bg-background text-foreground text-[13.5px] leading-[20px] antialiased">
      {textStates.map((state) => (
        <Text testID={state.id} variant={state.variant}>
          {state.text}
        </Text>
      ))}
      {host.params.motion === true ? (
        <>
          <Text testID="text-glitch" variant="glitch">Glitch</Text>
          <Text testID="text-hover-enter" variant="hover-enter">Enter</Text>
        </>
      ) : null}
    </View>
  );
}
