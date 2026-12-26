import "../../src/host/install";

import { Text, View, mount, signal, untracked } from "nsh";

import { startDesktopShell } from "../../src/desktop";
import { WindowLink } from "../../src/desktop/window-link";
import { takeMessage, type TakeMessage, type WindowMessage } from "../../src/desktop/window-messages";
import { storageReady } from "../../src/state/storage";

const FIRST = 0;
const lines = signal<string[]>([]);
const say = (line: string) => lines.set([...untracked(lines), line]);

async function run(): Promise<void> {
  await storageReady;
  let take: TakeMessage = () => undefined;
  const hear = (order: number, message: WindowMessage) => takeMessage(order, FIRST, JSON.stringify(message), take);
  const joining = WindowLink.join((heard) => { take = heard; });
  const page = { localStorage: globalThis.localStorage, window: globalThis.window };
  for (const name of Object.keys(page)) Object.defineProperty(globalThis, name, { value: undefined, configurable: true, writable: true });
  hear(1, { type: "write", key: "early", value: "kept" });
  hear(1, { type: "entries", entries: [["language", "uk"], ["size", "13"]] });
  Object.assign(globalThis, page);
  const link = await joining;
  say(`joined:${localStorage.getItem("language")}:${localStorage.getItem("only-here")}:${localStorage.getItem("early")}`);

  window.addEventListener("storage", ({ key, oldValue, newValue }) => {
    say(`storage:${key}:${oldValue}>${newValue}:${localStorage.getItem(key ?? "")}`);
  });
  localStorage.setItem("size", "15");
  hear(1, { type: "write", key: "size", value: "20" });
  say(`own:${localStorage.getItem("size")}`);
  hear(1001, { type: "write", key: "language", value: null });
  hear(1000, { type: "write", key: "language", value: "de" });
  hear(1002, { type: "write", key: "size", value: "30" });

  localStorage.setItem("oc.lastSession.v1", "own chat");
  hear(1002, { type: "write", key: "oc.lastSession.v1", value: "main window's chat" });
  say(`chat:${localStorage.getItem("oc.lastSession.v1")}`);
  const chats = (...servers: string[]) => JSON.stringify({ version: 1, runtimes: Object.fromEntries(servers.map((server) => [server, { sessionId: `s-${server}` }])) });
  hear(1003, { type: "write", key: "oc.lastSession.v1", value: chats("host:b", "host:c"), runtime: "host:b" });
  say(`chats:${Object.keys(JSON.parse(localStorage.getItem("oc.lastSession.v1") ?? "{}").runtimes).join()}`);

  const shell = startDesktopShell({ dispatch: (windowId, event, detail) => say(`event:${windowId}:${event}:${String(detail)}`) });
  if (!shell) throw new Error("No desktop shell");
  link.serve(shell, "window-3");
  hear(1003, { type: "event", event: "openchamber:zoom", detail: "zoom-in" });

  const version = link.call("desktop_get_update_channel", {});
  const refused = link.call("desktop_unknown", {}).catch((error: Error) => error.message);
  hear(1004, { type: "answer", call: 2, error: "Unknown desktop command: desktop_unknown" });
  hear(1005, { type: "answer", call: 1, value: "stable" });
  say(`answers:${String(await version)}:${String(await refused)}`);
  say("done");
}

mount(() => (
  <View testID="link">
    <Text>{() => lines().join("\n")}</Text>
  </View>
));
void run().catch((error: Error) => say(`failed:${error.message}`));
