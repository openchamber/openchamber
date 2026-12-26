import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { flushDeferredStorage } from "@/stores/utils/safeStorage";
import { persistLastActiveSession, readLastActiveSession } from "@/sync/last-session-cache";

import { startDesktopShell } from "../../src/desktop";
import { OtherWindows } from "../../src/desktop/other-windows";
import { takeMessage, type TakeMessage } from "../../src/desktop/window-messages";
import { settleStorageWrites, storageReady } from "../../src/state/storage";

const SERVER = "http://127.0.0.1:4100";
const OTHER = "host:b";
const KEY = "oc.lastSession.v1";
const shown = signal("");
let order = 1000;

const entryOf = (sessionId: string, server = SERVER) => JSON.stringify({ version: 1, runtimes: { [server]: { sessionId, directory: "/repo", updatedAt: Date.now() + 1000 } } });

async function run(steps: string[]): Promise<void> {
  await storageReady;
  const opened = readLastActiveSession(SERVER)?.sessionId ?? "none";
  const elsewhere = readLastActiveSession(OTHER)?.sessionId;
  const shell = startDesktopShell({ openAppWindow: () => undefined });
  if (!shell) throw new Error("No desktop shell");
  let take: TakeMessage = () => undefined;
  let started = 0;
  const others = shell.otherWindows(() => new OtherWindows(shell, { start: () => ++started, stop: () => undefined }, (heard) => { take = heard; }));
  for (const step of steps) {
    const [window, action, server] = step.split(" ");
    const number = Number(window.replace("window-", ""));
    if (action === "opens") others.start({ kind: "app" });
    else if (window === "app") await shell.flushForQuit();
    else if (window === "main" && action === "closes") shell.windowClosed("main");
    else if (action === "is-on") shell.setRuntimeKey(window, server);
    else if (window === "main") persistLastActiveSession(SERVER, { sessionId: action, directory: "/repo" });
    else takeMessage(++order, number, action === "closes" ? "" : JSON.stringify({ type: "write", key: KEY, value: entryOf(action, server), runtime: server }), take);
    flushDeferredStorage();
  }
  await settleStorageWrites();
  shown.set(`opened:${opened}${elsewhere ? ` and ${elsewhere}` : ""}`);
}

mount(() => (
  <Window id="main" title="OpenChamber">
    {() => <View testID="desktop-main"><Text>{shown()}</Text></View>}
  </Window>
));
void run(JSON.parse(String(host.params.steps))).catch((error: Error) => shown.set(`failed:${error.message}`));
