import { mount, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { createPressFocus, focusedButton } from "../../src/ui/press-focus";

function Row() {
  const pressFocus = createPressFocus();
  const drawing = signal(1);
  const noted = signal("nothing");
  const views = new Map<number, ViewRef>();
  const read = () => {
    const at = [...views].find(([, view]) => view === focusedButton())?.[0];
    noted.set(at === undefined ? "nothing" : `drawing ${at}`);
  };
  const row = (count: number) => (
    <View testID="row" role="button" accessibilityLabel="Row" ref={(node) => { views.set(count, node); pressFocus.ref(node); }}
      onPressDown={pressFocus.onPressDown} onPress={() => undefined}><Text>{`row ${count}`}</Text></View>
  );
  return (
    <View>
      {() => drawing() === 1 ? row(1) : row(2)}
      <View testID="redraw" class="h-8 w-20" onMouseEnter={() => drawing.set(2)} />
      <View testID="read" class="h-8 w-20" onMouseEnter={read} />
      <Text testID="noted">{() => `noted ${noted()}`}</Text>
    </View>
  );
}

mount(() => <Row />);
