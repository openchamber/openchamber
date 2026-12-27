import { mount, signal, Text, View } from "nsh";

import "../../src/host/install";

import { BrowserPane } from "../../src/ui/browser-pane";

const asked = signal<number | null>(null);

mount(() => (
  <View class="h-[700px] w-[900px] flex-col bg-background">
    <Text testID="zoom-asked">{`asked ${asked()?.toFixed(4) ?? "nothing"}`}</Text>
    <BrowserPane testID="browser" initialUrl="" visible onZoom={(factor) => asked.set(factor)} />
  </View>
));
