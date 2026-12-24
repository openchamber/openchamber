import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { createHoverPause } from "../../src/chat/hover-pause";
import { Button } from "../../src/ui/button";

const at = { x: 40, y: 300 };

function Fixture() {
  const pause = createHoverPause();
  const reached = signal("nothing");
  const wheel = (x: number, y: number) => {
    pause.wheel({ delta: { x, y }, pagePosition: at });
    pause.scrolled();
  };
  const move = (x: number) => pause.moved()?.({ pagePosition: { x: at.x + x, y: at.y }, pressedButton: null });
  return (
    <View class="flex-1">
      <Button testID="wheel" label="Wheel" onPress={() => wheel(0, 50)} />
      <Button testID="sideways" label="Sideways" onPress={() => wheel(50, 0)} />
      <Button testID="own-scroll" label="Own scroll" onPress={() => pause.scrolled()} />
      <Button testID="held-wheel" label="Held wheel" onPress={() => { pause.press(); wheel(0, 50); }} />
      <Button testID="still" label="Still" onPress={() => move(0)} />
      <Button testID="move" label="Move" onPress={() => move(3)} />
      <Text>{`content ${pause.contentStyle()?.pointerEvents ?? "auto"}`}</Text>
      <Text>{`moves ${pause.moved() ? "heard" : "ignored"}`}</Text>
      <Text>{`reached ${reached()}`}</Text>
      <View testID="chat" class="w-full" onPress={() => reached.set("chat")}>
        <View style={pause.contentStyle()}>
          <View testID="diff" class="h-40 w-full" onPress={() => reached.set("diff")} />
        </View>
      </View>
    </View>
  );
}

mount(Fixture);
