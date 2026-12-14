import { cleanup, mount, signal, Text, View } from "nsh";

import { observeRoundedBox, useRoundedBox } from "../../../src/ported/hooks/useRoundedBox";
import { useHook } from "../../../src/state/hooks/use-hook";

function Fixture() {
  const width = signal(140);
  const topRight = signal(9);
  const result = useHook(() => useRoundedBox({ topLeft: 4, topRight: topRight(), bottomLeft: 12 }));
  const observations = signal(0);
  const stop = observeRoundedBox(() => result()[1], () => observations.update((count) => count + 1));
  cleanup(stop);
  return (
    <View>
      <View testID="box" style={{ width: width(), height: 60 }} onLayout={result()[0]} />
      <Text testID="value">{JSON.stringify(result()[1])}</Text>
      <Text testID="observations">{`Observations: ${observations()}`}</Text>
      <View testID="grow" role="button" onPress={() => width.set(180)}><Text>Grow</Text></View>
      <View testID="radius" role="button" onPress={() => topRight.set(18)}><Text>Change radius</Text></View>
      <View testID="repeat" role="button" onPress={() => {
        result()[0]({ bounds: { origin: { x: 0, y: 0 }, size: { width: width(), height: 60 } } });
      }}><Text>Repeat layout</Text></View>
      <View testID="stop" role="button" onPress={stop}><Text>Stop observing</Text></View>
    </View>
  );
}

mount(() => <Fixture />);
