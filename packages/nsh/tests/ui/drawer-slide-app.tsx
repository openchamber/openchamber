import { cleanup, host, mount, signal, Text, View } from "nsh";

import { createDrawerSlide } from "../../src/ui/motion/drawer-slide";

function App() {
  const open = signal(false);
  const slide = createDrawerSlide({ open, edge: () => -400, enabled: () => true });
  cleanup(host.on("open", (next: boolean) => open.set(next)));
  return (
    <View>
      <View testID="drawer" class="h-20 w-20" style={slide.style()} />
      <Text>{`${slide.visible() ? "visible" : "hidden"} ${slide.started() ? "started" : "waiting"}`}</Text>
    </View>
  );
}

mount(App);
