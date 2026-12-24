import { mount, signal, Text, View } from "nsh";

import { Button } from "../../src/ui/button";
import { toolbarFit } from "../../src/ui/toolbar-fit";

// A row of two 100 point boxes and a 40 point one, in as much room as the test asks for: the first and the last step drop a box, the one between changes nothing.
function Toolbar() {
  const room = signal(400);
  const label = signal("short");
  const fit = toolbarFit(3, label);
  const box = (width: number, name: string) => <View class="shrink-0" style={{ width }}><Text>{name}</Text></View>;
  return (
    <View class="flex-1">
      <View class="flex-row gap-2">
        <Button testID="narrow" label="Narrow" onPress={() => room.set(150)} />
        <Button testID="narrowest" label="Narrowest" onPress={() => room.set(60)} />
        <Button testID="wide" label="Wide" onPress={() => room.set(400)} />
      </View>
      <View class="flex-row overflow-hidden" style={{ width: room() }} onLayout={({ bounds }) => fit.onAvailable(bounds.size.width)}>
        <View class="grow shrink-0 flex-row" ref={fit.row} onLayout={fit.onContent}>
          {box(40, "kept")}
          {fit.step() >= 1 ? null : box(100, "first")}
          {fit.step() >= 3 ? null : box(100, "second")}
        </View>
      </View>
    </View>
  );
}

mount(Toolbar);
