import { mount, signal, Text, View } from "nsh";

import { useElementSize } from "../../../src/ported/hooks/useElementSize";
import { useHook } from "../../../src/state/hooks/use-hook";

function Fixture() {
  const measured = useHook(useElementSize);
  const width = signal(120);
  const visible = signal(true);
  const size = () => measured()[1];
  return (
    <View>
      <Text testID="size">{size() ? `${size()?.width} × ${size()?.height}` : "No measurement"}</Text>
      {visible() ? <View ref={measured()[0]} onLayout={measured()[0].onLayout} style={{ width: width(), height: 48 }} /> : null}
      <View testID="grow" role="button" onPress={() => width.set(200)}><Text>Grow</Text></View>
      <View testID="toggle" role="button" onPress={() => visible.set(!visible())}><Text>Toggle</Text></View>
      <View testID="reset" role="button" onPress={() => width.set(120)}><Text>Reset width</Text></View>
    </View>
  );
}

mount(Fixture);
