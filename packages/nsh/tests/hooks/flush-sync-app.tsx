import { Storage, Text, View, mount } from "nsh";
import { useState } from "react";
import { flushSync } from "react-dom";

import { useHook } from "../../src/state/hooks/use-hook";

import { FLUSH_KEY } from "./flush-sync-keys";

let setCount: ((next: number) => void) | undefined;
let rendered = 0;

function Host() {
  const value = useHook(() => {
    const [count, set] = useState(0);
    setCount = set;
    rendered = count;
    return String(count);
  });
  return <Text testID="count">{value()}</Text>;
}

function bump() {
  const seen: number[] = [];
  flushSync(() => setCount?.(1));
  seen.push(rendered);
  setCount?.(2);
  seen.push(rendered);
  void Storage.setItem(FLUSH_KEY, JSON.stringify(seen));
}

mount(() => (
  <View>
    <Host />
    <View testID="bump" role="button" accessibilityLabel="bump" onPress={bump}>
      <Text>bump</Text>
    </View>
  </View>
));
