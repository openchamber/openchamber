import { Storage, Text, View, host, mount } from "nsh";
import { Window } from "nsh/desktop";

import { startDesktopShell, startLocalServer } from "../../src/desktop";

const shell = startDesktopShell({ sessionLinkFallbackMs: 10_000, dispatch: (windowId, event) => { if (event === "openchamber:quitting") Storage.setItem("left", windowId); }, openAppWindow: () => undefined });

host.on("quit-and-stop", () => void shell?.requestQuit(true));
void startLocalServer()?.then(() => Storage.setItem("server", "started"));

mount(() => (
  <Window id="main" title="OpenChamber">
    {() => <View testID="desktop-main" class="flex-1"><Text>main</Text></View>}
  </Window>
));
