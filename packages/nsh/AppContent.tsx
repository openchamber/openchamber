import "./src/host/install";
import "./src/host/app-version";
import { computed, effect, host, platform, signal, Storage, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { Application } from "nsh/desktop";
import { DesktopNative, DesktopServer, Perf } from "openchamber-native";

import { ChatScreen } from "./src/chat/ChatScreen";
import { desktopBridge, otherWindows, startDesktopShell, useDesktopBridge } from "./src/desktop";
import { setDeepLinkScheme } from "./src/desktop/links";
import { runUpdaterProbe } from "./src/desktop/updater-probe";
import { appWindowId, opensWindows, windowRequest, type MiniChatRequest } from "./src/desktop/window-request";
import { emitToPackagesUi } from "./src/host/window";
import { direction, initializeLocale } from "./src/lib/i18n";
import { ConnectedApp } from "./src/app/connection/connected-app";
import { followHostLinks } from "./src/app/connection/host-actions";
import { followServerConnection, serverConnection, shownConnection } from "./src/app/connection/server-connection";
import { followInterfaceScale } from "./src/app/interface-scale";
import { followMobileKeyboardMode } from "./src/app/mobile-keyboard-mode";
import { followProfileLocale } from "./src/app/profile-locale";
import { loadSurface } from "./src/app/load-surface";
import { currentTitleBar, titleBarChrome, windowControlsSide, windowDragEnabled } from "./src/host/title-bar";
import { SELECTION_KEY } from "./src/perf/selection-probe";
import { getRuntimeKey, isTransientRuntimeKey } from "./src/state/runtime-switch";
import { DataScreen } from "./src/session/session-screen";
import { AppRoot } from "./src/testbuild/AppRoot";
import { enterDesktopShell } from "./src/testbuild/desktop-identity";
import { runsOnOwnServer } from "./src/testbuild/own-server";
import { connectionFailed, ConnectScreen, connectTestBuild, connectWindow, discoveryError, discovering, DiscoveringScreen, everConnected, needsConnection, WiredList } from "./src/testbuild/TestBuild";
import { WindowResizeEdges } from "./src/ui/window-resize-edges";
import { WindowsWindowControls } from "./src/ui/windows-window-controls";
import { createNativeMobileConnection } from "./src/app/mobile-connect/native-connection";
import { Onboarding } from "./src/app/onboarding";
import { status } from "./src/sources/desktop-data";
import { fixtureSource } from "./src/sources/transcript-source";
import { installRuntimeEndpointReset } from "@/apps/runtimeEndpointReset";
import { useUIStore } from "@/stores/useUIStore";
import { phoneSurface } from "./src/host/phone-surface";
import { WhenStarted } from "./src/web/page/start/engine-part";

const fixtures = host.params.fixtures ? String(host.params.fixtures) : undefined;
const perf = Perf.flags();
const phone = platform.os === "ios" || platform.os === "android" || host.params.layout === "phone";
Object.defineProperty(window, "__OPENCHAMBER_SURFACE__", { value: untracked(phoneSurface) ? "mobile" : "desktop", configurable: true, writable: true });
const replay = fixtures !== undefined || perf.marks || perf.scrollLog || perf.autoSendMs != null;
const diagnostics = host.params.dataDiagnostics === "true";
const onSelection = host.params.selectionProbe ? (text: string) => void Storage.setItem(SELECTION_KEY, text) : undefined;

// As React's main.tsx: a runtime switch (the native connection opening, Change server) rebuilds
// the OpenCode client on the new base and resets the stores that belong to the old server.
if (!replay) installRuntimeEndpointReset();
export const backgroundLaunch = !replay && !phone && !windowRequest && DesktopServer.backgroundLaunchRequested();
let connection: Promise<void> | null = null;
export function startAppConnection(): Promise<void> {
  connection ??= replay ? Promise.resolve() : windowRequest ? connectWindow(windowRequest) : connectTestBuild();
  return connection;
}
const page = signal<"app" | "wired">("app");
const mobileConnection = phone && !replay ? createNativeMobileConnection(() => page.set("app")) : undefined;
void initializeLocale();
followInterfaceScale();
if (!replay) followMobileKeyboardMode();
if (!replay && platform.os === "web") followProfileLocale();
const deepLinkScheme = "openchamber-testbuild";
setDeepLinkScheme(deepLinkScheme);
const windowFailed = (error: Error) => console.warn(`[desktop] could not open a window: ${error.message}`);
export const desktopShell = phone ? null : startDesktopShell({
  deferAutoUpdates: backgroundLaunch,
  sessionLinkFallbackMs: null,
  openAppWindow: !opensWindows ? undefined : () => {
    if (windowRequest) void desktopBridge()?.invoke("desktop_new_window");
    else void otherWindows().then((windows) => windows.start({ kind: "app" })).catch(windowFailed);
  },
  openHostWindow: !opensWindows ? undefined : (target) => {
    void otherWindows().then((windows) => windows.openOnHost(target)).catch(windowFailed);
  },
  openMiniChat: !opensWindows ? undefined : (target) => {
    if (windowRequest) void desktopBridge()?.invoke("desktop_open_draft_mini_chat_window", { directory: target.directory, projectId: target.projectId });
    else void otherWindows().then((windows) => windows.openMiniChat(target)).catch(windowFailed);
  },
  trayMiniChat: opensWindows,
  deepLinkScheme,
  dispatch: (windowId, event, detail) => {
    if (windowId === appWindowId) emitToPackagesUi(event, detail);
  },
});
// Start the owned server only after the desktop shell exists.
if (!backgroundLaunch) void startAppConnection();
if (desktopShell && !windowRequest && DesktopNative.updaterProbe()) void runUpdaterProbe(desktopShell);

export function Shell() {
  useDesktopBridge();
  if (!replay) enterDesktopShell();
  void startAppConnection();
  if (!replay) followServerConnection();
  if (desktopShell && !replay) {
    effect(() => {
      const runtimeKey = getRuntimeKey();
      if (!isTransientRuntimeKey(runtimeKey)) void desktopBridge()?.invoke("desktop_set_window_runtime_key", { runtimeKey });
    });
    if (windowRequest?.kind !== "mini-chat") followHostLinks(startAppConnection());
  }
  if (windowRequest) {
    effect(() => {
      if (status().state !== "idle") discovering.set(false);
    });
  }
  const miniChatRequest = (): MiniChatRequest => windowRequest?.kind === "mini-chat" && untracked(serverConnection).key === (windowRequest.server?.key ?? "")
    ? windowRequest : { kind: "mini-chat", sessionId: null, directory: null, projectId: null };
  const miniChat = loadSurface(() => windowRequest?.kind === "mini-chat", () => import("./src/app/mini-chat"));
  const mobileShell = loadSurface(() => !replay && phoneSurface(), () => import("./src/app/mobile-shell"));
  effect(() => {
    if (!phoneSurface() && useUIStore.getState().isMobile) useUIStore.getState().setIsMobile(false);
  });
  const view = computed(() => (discovering() ? "discovering" : needsConnection() || connectionFailed() ? "connect" : !everConnected() ? "discovering" : page() === "wired" ? "wired" : "app"));
  const phoneConnect = loadSurface(() => phone && view() === "connect", () => import("./src/ui/mobile-connection-welcome"));
  const phoneReplay = loadSurface(() => replay && phoneSurface(), () => import("./src/mobile/MobileChat"));
  const startupFailed = () => !everConnected() && (Boolean(discoveryError()) || status().state === "down");
  const connected = (screen: () => JSX.Element) => () => {
    if (shownConnection() === null) return <DiscoveringScreen />;
    return untracked(() => <ConnectedApp>{screen()}</ConnectedApp>);
  };
  const liveScreen = () => (
    <View style={{ direction: direction() }} class="flex-1 bg-background text-[1rem] leading-[1.5] font-normal text-foreground antialiased">
      {view() === "discovering" ? (
        <DiscoveringScreen />
      ) : view() === "connect" && phone ? (
        (() => {
          const MobileConnectionWelcome = phoneConnect()?.MobileConnectionWelcome;
          return MobileConnectionWelcome ? <MobileConnectionWelcome connection={mobileConnection} onConnected={() => page.set("app")} /> : <DiscoveringScreen />;
        })()
      ) : view() === "connect" ? (
        runsOnOwnServer() ? <ConnectScreen /> : platform.os === "windows" || platform.os === "linux" ? (
          <View class="flex-1">
            {startupFailed() ? (
              <View class="items-center gap-2 p-4">
                <Text class="text-foreground">Could not connect to OpenChamber.</Text>
                <Text role="button" focusable class="text-foreground" onPress={() => Application.restart()}>
                  Restart OpenChamber
                </Text>
              </View>
            ) : null}
            <Onboarding onConnected={() => page.set("app")} />
          </View>
        ) : <Onboarding onConnected={() => page.set("app")} />
      ) : view() === "wired" ? (
        <WiredList onClose={() => page.set("app")} />
      ) : diagnostics ? (
        <DataScreen />
      ) : phoneSurface() ? (
        (() => {
          const MobileShell = mobileShell()?.MobileShell;
          return MobileShell ? connected(() => <WhenStarted><MobileShell /></WhenStarted>)() : <DiscoveringScreen />;
        })()
      ) : windowRequest?.kind === "mini-chat" ? (
        (() => {
          const MiniChatRoot = miniChat()?.MiniChatRoot;
          return MiniChatRoot ? connected(() => <WhenStarted><MiniChatRoot request={miniChatRequest()} /></WhenStarted>)() : <DiscoveringScreen />;
        })()
      ) : (
        connected(() => <AppRoot onShowWired={() => page.set("wired")} />)()
      )}
    </View>
  );
  const screen = () => {
    if (!replay) return liveScreen();
    if (phoneSurface()) {
      return <>{() => {
        const MobileChat = phoneReplay()?.MobileChat;
        return MobileChat ? <MobileChat replaySource={fixtureSource({ dir: fixtures })} /> : null;
      }}</>;
    }
    return (
      <View style={{ direction: direction() }} class="flex-1 text-[1rem] leading-[1.5] font-normal antialiased">
        <ChatScreen source={fixtureSource({ dir: fixtures })} onSelection={onSelection} />
      </View>
    );
  };
  if (titleBarChrome() !== "frameless") return screen();
  const integratedTitleBar = () => !replay && !diagnostics && !phoneSurface() && view() === "app" && shownConnection() !== null;
  return (
    <View class="relative flex-1 bg-background text-[1rem] leading-[1.5] font-normal text-foreground antialiased">
      {!integratedTitleBar() ? (
        <View
          desktop={{ windowDrag: windowDragEnabled() }}
          class={`shrink-0 flex-row items-center ${windowControlsSide() === "left" ? "justify-start" : "justify-end"}`}
          style={{ direction: "ltr", height: currentTitleBar().height }}
        >
          <WindowsWindowControls visible position={windowControlsSide()} />
        </View>
      ) : null}
      {screen()}
      <WindowResizeEdges />
    </View>
  );
}
