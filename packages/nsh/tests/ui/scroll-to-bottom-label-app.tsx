import "../../src/host/install";

import { effect, keymap, mount, signal, Text, View } from "nsh";

import ScrollToBottomButton from "../../src/ui/scroll-to-bottom-button";

function App() {
  const label = signal("Sonnet is thinking");
  const clicks = signal(0);
  effect(() => keymap.bind({ f7: () => label.set("Sonnet is composing") }, { when: "always", forFocus: true, overFocused: true }));
  return (
    <View class="h-[200px] w-[390px] justify-end">
      <Text>{`clicks:${clicks()}`}</Text>
      <View class="relative">
        <ScrollToBottomButton testID="scroll" visible working workingLabel={label()} onClick={() => clicks.set(clicks() + 1)} />
      </View>
    </View>
  );
}

mount(App);
