import { mount, signal, Text, View } from "nsh";
import type { Modifiers } from "nsh";

import { usePdfZoom } from "../../../src/ported/hooks/usePdfZoom";
import type { PdfZoomScroller } from "../../../src/ported/hooks/usePdfZoom";
import { useHook } from "../../../src/state/hooks/use-hook";
import { Button } from "../../../src/ui/button";

const sizes = [{ width: 300, height: 300 }, { width: 300, height: 300 }];
const modifiers: Modifiers = { alt: false, control: false, platform: false, shift: false, altGraph: false };
const position = { x: 150, y: 100 };

function Fixture() {
  const offset = signal({ x: 0, y: 400 });
  const handled = signal(false);
  const scroller: PdfZoomScroller = {
    viewport: () => ({ width: 300, height: 200 }),
    pageLeft: () => 8,
    offset,
    scrollTo: offset.set,
  };
  const zoom = useHook(() => usePdfZoom(scroller, sizes, 300));
  const wheel = (control: boolean) => {
    handled.set(zoom().onWheel({
      position, pagePosition: position, delta: { x: 0, y: -30 }, deltaMode: "points", modifiers: { ...modifiers, control },
    }));
  };
  return (
    <View>
      <Button testID="center" label="Zoom around center" onPress={() => zoom().zoomAtCenter(2)} />
      <Button testID="maximum" label="Maximum zoom" onPress={() => zoom().zoomAtCenter(100)} />
      <Button testID="wheel" label="Wheel" onPress={() => wheel(false)} />
      <Button testID="modified-wheel" label="Modified wheel" onPress={() => wheel(true)} />
      <Button testID="pinch" label="Pinch" onPress={() => zoom().onPinch({
        phase: "move", position, pagePosition: position, delta: 1, modifiers,
      })} />
      <Text>{`width:${zoom().pageWidth}`}</Text>
      <Text>{`offset:${offset().x}:${offset().y}`}</Text>
      <Text>{`wheel:${handled()}`}</Text>
    </View>
  );
}

mount(Fixture);
