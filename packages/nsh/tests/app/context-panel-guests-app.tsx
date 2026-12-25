import { cleanup, effect, host, mount, signal, Storage, Text, View } from "nsh";
import type { Sessions, SessionsByDirectory } from "openchamber-native";

import { setGuestScopePaths } from "@/lib/guests/folders";
import { useGuestsStore } from "@/lib/guests/store";
import type { RelayTunnelWebSocket } from "@/lib/relay/tunnel-client";
import { setRuntimeUrlAuthToken } from "@/lib/runtime-auth";
import { getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { createRuntimeUrlResolver, setRuntimeUrlResolver } from "@/lib/runtime-url";
import { pluginModeFromId, type PluginContextPanelMode } from "@/lib/surfaces/modes";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ContextPanelScreen } from "../../src/app/context-panel";
import { installPluginPaneHost } from "../../src/app/guests";
import { base64ToBytes } from "../../src/host/guest-frame-channel";
import { bridgeRuntimeAPIs, setGuestSurfaceSocketOpener } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { GuestModePane } from "../../src/ui/guest-mode-pane";
import { GUEST_SURFACE_FRAME } from "../../src/ui/guest-surface-pane.states";
import { pluginPaneHost, setPluginPaneHost } from "../../src/ui/plugin-pane-host";
import { DIRECTORY, SESSION } from "./context-panel-keys";
import { GUEST_PANE_KEY } from "./context-panel-guests-keys";

bridgeRuntimeAPIs();
bridgeSync({ sessions: signal<SessionsByDirectory>({ entries: [] }), live: signal<Sessions>({ items: [], loaded: true }), load: async () => undefined, directory: () => DIRECTORY });
// SAFETY: the panel reads only id, title and directory of a session; the rest of Session stays out of the fixture.
useGlobalSessionsStore.setState({ activeSessions: [{ id: SESSION, title: "Chat", directory: DIRECTORY, time: { created: 1, updated: 1 } }] as never, archivedSessions: [] });
useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: DIRECTORY });
const serviceOnly = host.params.serviceOnly === "true";
if (serviceOnly) setGuestScopePaths([DIRECTORY]);
useGuestsStore.setState({
  status: "ready",
  runtimeKey: serviceOnly ? getRuntimeKey() : "",
  guests: serviceOnly ? [{
    id: "print-queue",
    name: "Print Queue",
    icon: "task",
    folders: [DIRECTORY],
    capabilities: { requested: ["service"], granted: ["service"] },
    service: { runtime: "host", surface: true, granted: true },
  }] : [],
});

const key = normalizeContextPanelDirectoryKey(DIRECTORY);
const GUEST = pluginModeFromId("print-queue");
const ui = () => useUIStore.getState();
useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });
ui().openContextSurface(key, GUEST);

const log: string[] = [];
const record = (entry: string) => {
  log.push(entry);
  void Storage.setItem(GUEST_PANE_KEY, JSON.stringify(log));
};

useGuestsStore.subscribe((state, previous) => { if (state.status !== previous.status) record(`catalog:${state.status}`); });

let latest = 1;
let activeSocket: RelayTunnelWebSocket | null = null;
let closedSocket: RelayTunnelWebSocket | null = null;

function deliverFrame(socket: RelayTunnelWebSocket | null, title = `Print frame ${latest}`): void {
  if (!socket) return;
  const { width, height, mime, base64 } = GUEST_SURFACE_FRAME;
  const bytes = base64ToBytes(base64);
  if (!bytes) throw new Error("Invalid surface fixture image");
  socket.onmessage?.({ data: JSON.stringify({ type: "frame", seq: latest, width, height, mime, bytes: bytes.length, title, agentActive: false }) });
  socket.onmessage?.({ data: bytes.slice().buffer });
}

if (serviceOnly) {
  setRuntimeUrlResolver(createRuntimeUrlResolver({ apiBaseUrl: "http://localhost:9" }));
  setRuntimeUrlAuthToken("fixture", Date.now() + 60_000);
  setGuestSurfaceSocketOpener(() => {
    const socket: RelayTunnelWebSocket = {
      get readyState() { return activeSocket === socket ? 1 : 3; },
      binaryType: "arraybuffer",
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send: () => {},
      close: () => {
        if (activeSocket === socket) activeSocket = null;
        closedSocket = socket;
        record("surface-closed");
        socket.onclose?.({ code: 1000, reason: "" });
      },
    };
    activeSocket = socket;
    queueMicrotask(() => {
      if (activeSocket !== socket) return;
      record("surface-opened");
      socket.onopen?.();
      deliverFrame(socket);
    });
    return socket;
  });
  installPluginPaneHost();
  const connect = pluginPaneHost();
  if (!connect) throw new Error("Missing plugin pane host");
  setPluginPaneHost((props) => {
    record("page-host-mounted");
    return connect(props);
  });
  useUIStore.subscribe((state, previous) => {
    const hadTab = previous.contextPanelByDirectory[key]?.tabs.some((tab) => tab.mode === GUEST);
    if (hadTab && !state.contextPanelByDirectory[key]?.tabs.some((tab) => tab.mode === GUEST)) record("guest-tab-closed");
  });
}

function LiveGuestPane(props: { mode: PluginContextPanelMode; active: boolean }) {
  return <GuestModePane mode={props.mode} active={props.active} testID="live-guest" />;
}

export function RecordingPane(props: { mode: PluginContextPanelMode; active: boolean }) {
  record(`mount:${props.mode}`);
  effect(() => record(`active:${props.active}`));
  cleanup(() => record(`unmount:${props.mode}`));
  return null;
}

mount(() => (
  <View class="h-[800px] w-[1280px] flex-row bg-background">
    <View class="w-[200px] flex-col gap-1">
      <Button testID="show-git" label="Git" onPress={() => ui().openContextSurface(key, "git")} />
      <Button testID="show-guest" label="Guest" onPress={() => ui().openContextSurface(key, GUEST)} />
      <Button testID="lose-catalog" label="Lose catalog" onPress={() => useGuestsStore.setState({ status: "loading" })} />
      <Button testID="restore-catalog" label="Restore catalog" onPress={() => useGuestsStore.setState({ status: "ready" })} />
      <Button testID="switch-runtime" label="Switch runtime" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: "http://localhost:9/", runtimeKey: "other-runtime" })} />
      {serviceOnly ? <>
        <Button testID="push-frame" label="Push frame" onPress={() => { latest += 1; deliverFrame(activeSocket); }} />
        <Button testID="lose-scope" label="Lose scope" onPress={() => setGuestScopePaths(["/other"])} />
        <Button testID="remove-guest" label="Remove guest" onPress={() => useGuestsStore.setState({ guests: [] })} />
        <Button testID="late-frame" label="Late frame" onPress={() => deliverFrame(closedSocket, "Retired frame")} />
      </> : null}
    </View>
    <View class="flex-1" />
    <ContextPanelScreen testID="panel" guestPane={serviceOnly ? LiveGuestPane : RecordingPane} git={() => <Text testID="body-git">Git body</Text>} />
  </View>
));
