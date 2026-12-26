import { mount, signal, Text, View } from "nsh";

import { toast, toasterOf } from "../../src/ui/toast";

const asked: (() => void)[] = [];
const waiting = signal(true);
globalThis.__nsh_start = {
  ready: () => !waiting(),
  waiting: () => waiting(),
  answers: () => {},
  whenReady: (run) => { if (waiting()) asked.push(run); else run(); },
  claim: () => {},
  keep: () => {},
  storagePrefix: "",
};

toast.error("Could not load");
toast.info("Gone before it showed", { id: "gone" });
toast.dismiss("gone");

function App() {
  const shown = () => toasterOf().shown().filter(({ status }) => status !== "ending").map(({ id }) => toasterOf().contents()[id]?.title ?? id);
  return (
    <View class="h-[200px] w-[390px]">
      <Text>{() => `shown:${shown().join() || "none"}`}</Text>
      <View testID="engine" class="h-6 w-20" onPress={() => { waiting.set(false); for (const run of asked.splice(0)) run(); }} />
    </View>
  );
}

mount(App);
