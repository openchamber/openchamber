import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { subscribePartLoadFailed } from "@/lib/chunkLoadRecovery";

import { loadSurface } from "../../src/app/load-surface";

const open = signal(false);
const notice = signal("no notice");
let attempts = 0;
subscribePartLoadFailed(() => notice.set("notice"));

function Screen() {
  const surface = loadSurface(open, async () => {
    attempts += 1;
    if (attempts <= 2) throw { toString: () => "Error: https://host/nsh-plot.wasm: HTTP 404" };
    return { words: "came later" };
  }, () => open.set(false));
  return <Text>{surface()?.words ?? "not loaded"}</Text>;
}

mount(() => (
  <View class="flex-1 flex-col">
    <View testID="open" role="button" accessibilityLabel="open" onPress={() => open.set(true)}><Text>press</Text></View>
    <Text>{open() ? "screen open" : "screen closed"}</Text>
    <Text>{notice()}</Text>
    <Screen />
  </View>
));
