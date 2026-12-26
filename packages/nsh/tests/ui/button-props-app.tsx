import { mount, signal, Text, View } from "nsh";

import { Button } from "../../src/ui/button";

function Screen() {
  const blocked = signal<true | undefined>(undefined);
  const name = signal<string | undefined>("First");
  const listens = signal(true);
  const presses = signal(0);
  const parentPresses = signal(0);
  const swapped = signal(false);
  return (
    <View class="items-start gap-2 p-4">
      <View onPress={() => parentPresses.set(parentPresses() + 1)}>
        <Button testID="target" label="Target" accessibilityLabel={name()} disabled={blocked()}
          onPress={listens() ? () => presses.set(presses() + 1) : undefined} />
      </View>
      <Button testID="block" label="Block" onPress={() => blocked.set(blocked() ? undefined : true)} />
      <Button testID="rename" label="Rename" onPress={() => name.set(name() ? undefined : "First")} />
      <Button testID="deafen" label="Deafen" onPress={() => listens.set(!listens())} />
      <Button testID="swap" onPress={() => swapped.set(!swapped())}>{swapped() ? <Text>After</Text> : <Text>Before</Text>}</Button>
      <Text>{`own ${presses()} parent ${parentPresses()}`}</Text>
    </View>
  );
}

mount(Screen);
