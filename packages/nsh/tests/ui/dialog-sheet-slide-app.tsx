import { cleanup, host, mount, signal, Text, View } from "nsh";

import { dialogGrowth } from "../../src/ui/dialog/growth";
import { sheetBackdropClass, sheetSlideClass, sheetSlides } from "../../src/ui/dialog/sheet-slide";

function App() {
  const open = signal(false);
  cleanup(host.on("toggle", () => open.set(!open())));
  const { entered } = dialogGrowth(open);
  return (
    <View>
      <Text>{sheetSlides() ? "slides" : "fades"}</Text>
      <Text>{sheetSlideClass(entered()).includes("translate-y-full") ? "below the window" : "in place"}</Text>
      <Text>{sheetBackdropClass(entered()).includes("opacity-0") ? "backdrop clear" : "backdrop shown"}</Text>
    </View>
  );
}

mount(App);
