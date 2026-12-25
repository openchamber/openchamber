import { cleanup, host, mount, signal, Text, View } from "nsh";

import { dialogGrowth } from "../../src/ui/dialog/growth";

function App() {
  const open = signal(true);
  cleanup(host.on("toggle", () => open.set(!open())));
  const { growthClass, waits, showWhole } = dialogGrowth(open, true);
  cleanup(host.on("page", showWhole));
  const look = () => `${waits() ? "hidden" : "shown"} ${growthClass().includes("scale-[0.98]") ? "at 98%" : "full size"} ${growthClass().includes("transition-transform") ? "moving" : "at once"}`;
  return <View><Text>{look()}</Text></View>;
}

mount(() => <App />);
