import { Storage, Text, View, host, mount } from "nsh";
import { Window, currentWindow } from "nsh/desktop";

import { startDesktopShell, useDesktopBridge, type DesktopArgs, type DesktopValue } from "../../src/desktop";
import type { TrayAction } from "../../src/desktop/tray";

export const DESKTOP_LOG = "__desktop__";

export type DesktopLogEntry =
  | { kind: "result"; id: string; ok: true; value: DesktopValue }
  | { kind: "result"; id: string; ok: false; error: string }
  | { kind: "dispatch"; windowId: string; event: string; detail: DesktopValue }
  | { kind: "heard"; id: string; event: string; payload: DesktopValue };

type InvokeCall = { id: string; window?: string; command: string; args?: DesktopArgs; empty?: string };
type ListenCall = { id: string; event: string };

const log: DesktopLogEntry[] = [];
const record = (entry: DesktopLogEntry) => {
  log.push(entry);
  void Storage.setItem(DESKTOP_LOG, JSON.stringify(log));
};

const withUndefined = (args: DesktopArgs, field: string): DesktopArgs => {
  const copy: DesktopArgs = JSON.parse(JSON.stringify(args));
  JSON.stringify(copy, function (this: { [key: string]: DesktopValue | undefined }, key, value: DesktopValue) {
    if (key === field) this[key] = undefined;
    return value;
  });
  return copy;
};

let opened = 0;

function Body() {
  const window = currentWindow();
  const bridge = useDesktopBridge();
  host.on<InvokeCall>("desktop.invoke", (call) => {
    if ((call.window ?? "main") !== window.id || !bridge) return;
    bridge.invoke(call.command, call.empty ? withUndefined(call.args ?? {}, call.empty) : call.args ?? {}).then(
      (value) => record({ kind: "result", id: call.id, ok: true, value }),
      (error: Error) => record({ kind: "result", id: call.id, ok: false, error: error.message }),
    );
  });
  host.on<{ id: string; options: DesktopArgs }>("desktop.dialog", ({ id, options }) => {
    if (window.id !== "main" || !bridge) return;
    bridge.openDialog(options).then(
      (value) => record({ kind: "result", id, ok: true, value }),
      (error: Error) => record({ kind: "result", id, ok: false, error: error.message }),
    );
  });
  host.on<ListenCall>("desktop.listen", ({ id, event }) => {
    if (window.id !== "main" || !bridge) return;
    void bridge.listen(event, ({ payload }) => record({ kind: "heard", id, event, payload: payload ?? null }));
  });
  return (
    <View testID={`desktop-${window.id}`} class="flex-1 text-[16px] leading-[1.5]">
      <Text>{window.id}</Text>
    </View>
  );
}

const shell = startDesktopShell({
  deepLinkScheme: "openchamber-testbuild",
  sessionLinkFallbackMs: Number(host.params.fallbackMs ?? 10_000),
  dispatch: (windowId, event, detail) => record({ kind: "dispatch", windowId, event, detail: detail ?? null }),
  openAppWindow: () => {
    opened += 1;
    Window.open(() => <Body />, { id: `window-${opened}`, title: "OpenChamber" });
  },
});

host.on<TrayAction>("desktop.trayAction", (action) => shell?.runTrayAction(action));

mount(() => (
  <Window id="main" title="OpenChamber" restoreBounds>
    {() => <Body />}
  </Window>
));
