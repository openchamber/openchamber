import { cleanup, host, mount, signal, Text, View } from "nsh";

import { dialogGrowthClass } from "../../src/ui/dialog/growth";

function App() {
  const open = signal(false);
  cleanup(host.on("toggle", () => open.set(!open())));
  const growth = dialogGrowthClass(open);
  return (
    <View>
      <Text>{growth().includes("scale-[0.98]") ? "at 98%" : "full size"}</Text>
      <Text>{growth().includes("duration-150 ease-out") ? "over 150 ms" : "another time"}</Text>
    </View>
  );
}

mount(App);
