import { cleanup, host, mount, signal, Text, View } from "nsh";

import { dialogGrowth } from "../../src/ui/dialog/growth";

function App() {
  const open = signal(false);
  cleanup(host.on("toggle", () => open.set(!open())));
  const { growthClass } = dialogGrowth(open);
  return (
    <View>
      <Text>{growthClass().includes("scale-[0.98]") ? "at 98%" : "full size"}</Text>
      <Text>{growthClass().includes("duration-150 ease-out") ? "over 150 ms" : "another time"}</Text>
    </View>
  );
}

mount(App);
