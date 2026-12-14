import { Text, View, mount, signal } from "nsh";

import { useRevealOnOpen } from "../../../../../../src/ported/components/chat/composer/ui/useRevealOnOpen";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

const open = signal(false);
const tick = signal(0);
const reveals = signal<string[]>([]);
const field = {
  current: {
    reveal: (options?: { vertical?: string; horizontal?: string; animated?: boolean }) => {
      reveals.update((list) => [...list, `${options?.vertical}/${options?.horizontal}/${options?.animated}`]);
    },
  },
};

function Host() {
  const state = useHook(() => {
    const isOpen = open();
    tick();
    useRevealOnOpen(field, isOpen);
    return `${isOpen ? "open" : "closed"}:${tick()}`;
  });
  return <Text testID="state">{state()}</Text>;
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

mount(() => (
  <View>
    <Host />
    <Text testID="reveals">{reveals().join(",") || "none"}</Text>
    <Button id="open" onPress={() => open.set(true)} />
    <Button id="close" onPress={() => open.set(false)} />
    <Button id="tick" onPress={() => tick.update((value) => value + 1)} />
  </View>
));
