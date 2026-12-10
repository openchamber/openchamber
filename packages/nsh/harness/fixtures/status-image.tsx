import { host, signal, Text, View } from "nsh";

import { StatusImage } from "../../src/ui/status-image";
import { BROKEN_IMAGE, READY_IMAGE, statusImageStates } from "../../src/ui/status-image.states";

export function StatusImageFixture() {
  if (host.params.replaceSource === true) {
    const source = signal(BROKEN_IMAGE);
    return (
      <View testID="fixture" class="self-start gap-4 p-4 bg-background text-foreground">
        <StatusImage testID="replacement" src={source()} alt="Screenshot" variant="thumbnail" class="size-16" imgClass="size-full" />
        <View role="button" onPress={() => source.set(READY_IMAGE)}>
          <Text>Replace image</Text>
        </View>
      </View>
    );
  }
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 p-4 bg-background text-foreground">
      {statusImageStates.map((state) => (
        <StatusImage testID={state.id} src={state.src} alt="Screenshot" variant={state.variant} class={state.class} imgClass="size-full object-cover" />
      ))}
    </View>
  );
}
