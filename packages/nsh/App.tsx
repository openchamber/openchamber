import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { backgroundLaunch, desktopShell, Shell, startAppConnection } from "./AppContent";
import { FirstKeys, RestOfWindow } from "./src/desktop/first-keys";
import { PageRoot, startPageLayer } from "./src/web/page/page-root";
import { windowFrame, windowTitleBar } from "./src/host/title-bar";

function showApp(): void {
  startPageLayer();
  mount(() => (
    <Window id="main" title="OpenChamber NSH Test" titleBar={windowTitleBar()} frame={windowFrame()} restoreBounds>
      {() => <><FirstKeys /><RestOfWindow>{() => <PageRoot surface="shell">{() => <Shell />}</PageRoot>}</RestOfWindow></>}
    </Window>
  ));
}

if (desktopShell && backgroundLaunch) {
  const shell = desktopShell;
  let foreground = false;
  shell.keepBackgroundWindowAvailable(() => {
    foreground = true;
    shell.startAutoUpdates();
    showApp();
  });
  void (async () => {
    await startAppConnection();
    if (foreground || !shell.server.canDetach()) {
      shell.startAutoUpdates();
      return;
    }
    shell.clearBackgroundWindowOpener();
    await shell.requestQuit(false, false);
  })();
} else showApp();
