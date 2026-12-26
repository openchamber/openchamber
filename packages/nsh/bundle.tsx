import "./src/web/page/start";
import { mount, platform, signal, Text, View } from "nsh";
import { Application, currentWindow, isAvailable, Window } from "nsh/desktop";
import { Data, DesktopNative, DesktopServer, ServerSwitch } from "openchamber-native";

import { appWindowId, stopThisWindow, windowRequest } from "./src/desktop/window-request";
import { macosMajorOf, macWindowTitleBar } from "./src/host/title-bar-layout";

function safeModuleError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const missing = message.match(/export named ['"]([\w$]+)['"]/i)
    ?? message.match(/(?:missing export|export not found)[: ]+['"]?([\w$]+)/i);
  if (missing) return `Missing module export: ${missing[1].slice(0, 100)}.`;
  if (error instanceof SyntaxError) return "The desktop module could not be linked or parsed.";
  if (error instanceof ReferenceError) return "The desktop module references a name that is unavailable.";
  return "The desktop module failed to load.";
}

async function afterSavedState<Module>(load: () => Promise<Module>): Promise<Module> {
  const { storageReady } = await import("./src/state/storage");
  await storageReady;
  if (windowRequest) {
    await ServerSwitch.place(windowRequest.kind === "mini-chat" ? windowRequest.server?.connection ?? null : null);
    await (await import("./src/desktop")).joinFirstWindow();
  }
  if (platform.os !== "web") await import("./src/host/install");
  return load();
}

const macos = platform.os === "macos";
const earlyDesktop = platform.os === "windows" || platform.os === "linux";
const miniChat = windowRequest?.kind === "mini-chat";
const size = !windowRequest ? undefined
  : miniChat ? { default: { width: 520, height: 760 }, min: { width: 360, height: 480 } }
  : { default: { width: 1280, height: 800 }, min: { width: 800, height: 520 } };
const background = earlyDesktop && !windowRequest && DesktopServer.backgroundLaunchRequested();

// App owns the background lifecycle and only mounts on a foreground request.
if (macos || (earlyDesktop && !background)) {
  const app = signal<typeof import("./AppContent") | undefined>(undefined);
  const failure = signal("");
  const load = async () => {
    try {
      if (macos) {
        const paint = await DesktopNative.waitForStartupPaint();
        console.info(`[startup] Startup paint: ${paint}`);
        if (paint === "timedOut") {
          failure.set("OpenChamber did not finish drawing its startup window.");
          return;
        }
      }
      console.info("[startup] Loading desktop shell");
      const timeoutSeconds = macos ? 5 : 8;
      const deadline = setTimeout(() => {
        const message = `The desktop shell did not load within ${timeoutSeconds} seconds.`;
        console.error(`[startup] ${message}`);
        failure.set(message);
      }, timeoutSeconds * 1000);
      try {
        const module = await afterSavedState(() => import("./AppContent"));
        if (!failure()) {
          app.set(module);
          console.info("[startup] Desktop shell loaded");
        }
      } catch (error) {
        const message = safeModuleError(error);
        console.error(`[startup] ${message}`);
        failure.set(message);
      } finally {
        clearTimeout(deadline);
      }
    } catch (error) {
      console.error("[startup] Desktop shell failed", error);
      failure.set("Could not start OpenChamber.");
    }
  };
  const content = () => {
    const Shell = app()?.Shell;
    return Shell ? <Shell /> : (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#18181b" }}>
        <Text style={{ color: "#fafafa", fontSize: 16 }} testID="desktop-startup-status">
          {failure() || "Connecting to OpenChamber…"}
        </Text>
        {failure() ? (
          <Text role="button" focusable style={{ marginTop: 16, color: "#bfdbfe" }} onPress={() => Application.restart()}>
            Restart OpenChamber
          </Text>
        ) : null}
      </View>
    );
  };
  const stopIfNotLoaded = () => {
    if (!app()) stopThisWindow();
  };
  const Content = () => {
    if (windowRequest) currentWindow().on("close", stopIfNotLoaded);
    return <>{content()}</>;
  };
  console.info(`[startup] Mounting window ${appWindowId}`);
  mount(() => (
    <Window
      id={appWindowId}
      title={miniChat ? "OpenChamber Mini Chat" : "OpenChamber NSH Test"}
      titleBar={macos ? macWindowTitleBar(macosMajorOf(platform.version)) : { style: "default" }}
      frame={macos || !isAvailable || (platform.os === "linux" && Data.localLinuxNativeFrame()) ? "default" : "none"}
      restoreBounds={!windowRequest}
      defaultSize={size?.default}
      minSize={size?.min}
      level={miniChat ? "floating" : undefined}
    >
      {() => <Content />}
    </Window>
  ));
  if (macos) {
    void load();
  } else {
    const start = () => {
      clearTimeout(watchdog);
      if (loading) return;
      loading = true;
      void load();
    };
    let loading = false;
    // An occluded window may not receive display frames.
    const watchdog = setTimeout(start, 1500);
    requestAnimationFrame(() => requestAnimationFrame(start));
  }
} else {
  void afterSavedState(() => import("./App")).catch((error: unknown) => console.error("[startup] App failed to load", error));
}
