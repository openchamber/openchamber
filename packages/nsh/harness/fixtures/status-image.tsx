import { View } from "nsh";

import { StatusImage } from "../../src/ui/status-image";
import { statusImageStates } from "../../src/ui/status-image.states";

export function StatusImageFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 p-4 bg-background text-foreground">
      {statusImageStates.map((state) => (
        <StatusImage testID={state.id} src={state.src} alt="Screenshot" variant={state.variant} class={state.class} imgClass="size-full object-cover" />
      ))}
    </View>
  );
}
