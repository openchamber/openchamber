import { mount, signal, Text, View } from "nsh";

import { useToolbarStep } from "../../../src/ported/hooks/useToolbarStep";
import { useHook } from "../../../src/state/hooks/use-hook";

function App() {
  const watching = signal(true);
  const moved = new Set<string>();
  const subscribers = new Set<() => void>();
  const ref = { current: {
    hasStep: (step: string) => moved.has(step),
    subscribeStep: (step: string, read: () => void) => {
      const listener = () => { if (step === "review") read(); };
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
  } };
  const folded = useHook(() => useToolbarStep(ref, "review", watching()));
  return (
    <View>
      <Text>{folded() ? "Review in menu" : "Review on toolbar"}</Text>
      <View testID="toggle-menu" role="button" onPress={() => watching.set(!watching())}><Text>Toggle menu</Text></View>
      <View testID="toggle-fold" role="button" onPress={() => {
        if (moved.has("review")) moved.delete("review");
        else moved.add("review");
        for (const notify of subscribers) notify();
      }}><Text>Resize toolbar</Text></View>
    </View>
  );
}

mount(App);
