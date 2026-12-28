import { platform, Scroll, signal, Storage, Text, untracked, UrlScheme, View } from "nsh";
import { Application } from "nsh/desktop";
import { Data, SecureStore, type Status } from "openchamber-native";

import { normalizePath } from "@/lib/pathNormalization";
import { loadSelectedSidebarPreview } from "../app/sidebar/startup-preview";
import { hasWebSessionRoute, readRoutedSessionAhead } from "../app/web-session-route";
import { resolveWebConnection } from "../lib/web-connection";
import { probeMobileServer } from "../app/mobile-connect/server-probe";
import { readMobileSavedConnections } from "../app/mobile-connect/saved-connections";
import { askPageServerDirectly } from "../host/fetch";
import { phoneSurface } from "../host/phone-surface";
import { currentTitleBar, startScreenDrag, windowDragEnabled } from "../host/title-bar";
import { connectAppWindow, openDefaultHost } from "../app/connection/host-actions";
import { onAnotherServer, serverConnection } from "../app/connection/server-connection";
import type { WindowRequest } from "../desktop/window-request";
import { status } from "../sources/desktop-data";
import { switchRuntimeEndpoint } from "../state/runtime-switch";
import { Button } from "../ui/button";
import { OpenChamberLogo } from "../ui/openchamber-logo/openchamber-logo";
import { connectOwnServer, runsOnOwnServer } from "./own-server";
import { OPENCODE_START_MS, ownServerFailed } from "./startup-failure";
import { TEST_BUILD_LABEL, WIRED } from "./wired";

const CONNECTION_KEY = "openchamber.nsh.testbuild.connection";
type Connection = { server: string; project: string; token: string };

function readConnection(raw: string | null): Connection | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Connection>;
    if (typeof value.server !== "string" || value.server.trim() === "") return null;
    return { server: value.server, project: typeof value.project === "string" ? value.project : "", token: typeof value.token === "string" ? value.token : "" };
  } catch {
    return null;
  }
}

export const discoveryError = signal("");
export const discovering = signal(true);
const opencodeMayStart = signal(false);

function waitForOpencode(): void {
  opencodeMayStart.set(true);
  setTimeout(() => opencodeMayStart.set(false), OPENCODE_START_MS);
}

const PHONE = platform.os === "ios" || platform.os === "android";
const PHONE_TOKEN_PREFIX = "openchamber.mobile.token.";

/** The phone keeps a server's client token in the OS secret store (the iOS Keychain); where there is none (Android in this build) it lives only in memory for the run. */
const sessionTokens = new Map<string, string>();
export async function readPhoneToken(server: string): Promise<string> {
  const held = sessionTokens.get(server);
  if (held) return held;
  try {
    return (await SecureStore.get(`${PHONE_TOKEN_PREFIX}${encodeURIComponent(server)}`)) ?? "";
  } catch {
    return "";
  }
}
export async function keepPhoneToken(server: string, token: string): Promise<void> {
  const key = `${PHONE_TOKEN_PREFIX}${encodeURIComponent(server)}`;
  if (!token) {
    sessionTokens.delete(server);
    await SecureStore.remove(key).catch(() => false);
    return;
  }
  sessionTokens.set(server, token);
  await SecureStore.set(key, token, 0).catch(() => undefined);
}

function webLaunchConnection(): { server: string; project: string | undefined } | null {
  if (platform.os !== "web") return null;
  return resolveWebConnection(UrlScheme.url() ?? null);
}

async function connectFirst(): Promise<void> {
  const saved = readConnection(await Storage.getItem(CONNECTION_KEY));
  if (PHONE) {
    if (saved && (await readMobileSavedConnections()).some((entry) =>
      Array.isArray(entry?.candidates) &&
      entry.candidates.some((candidate) => candidate?.kind === "direct" && candidate.url === saved.server))) {
      // A reachable server can still reject an expired or missing token. Leave the one-shot
      // native connection unused until the user has credentials the server accepts.
      const token = await readPhoneToken(saved.server);
      if ((await probeMobileServer(saved.server, token)) === "valid") {
        Data.connect(saved.server, saved.project || null, token || null);
      }
      return;
    }
    Data.connect();
    return;
  }
  if (saved) {
    if (!saved.token) askPageServerDirectly(saved.server);
    Data.connect(saved.server, saved.project || null, saved.token || null);
    return;
  }
  // A browser page comes from its OpenChamber server, as React's web app does: with nothing
  // saved, connect to the launch address's server and project (empty values count as absent,
  // the server defaulting to the page's origin), without carrying any saved token. Local
  // discovery reads the desktop app's settings file, which a browser cannot, so it would only
  // ever show the install-OpenCode chooser.
  const web = webLaunchConnection();
  if (web) {
    askPageServerDirectly(web.server);
    Data.connect(web.server, web.project ?? null, null);
    return;
  }
  Data.connect();
  if (!needsConnection()) return;
  try {
    const found = await Data.discoverLocal();
    await Storage.setItem(CONNECTION_KEY, JSON.stringify({ server: found.server, project: "", token: found.token }));
    Data.connect(found.server, null, found.token || null);
  } catch (failure) {
    discoveryError.set(String(failure));
  }
}

export async function connectTestBuild(): Promise<void> {
  try {
    if (runsOnOwnServer()) {
      console.info("[startup] Starting the test app's own server");
      if (!(await connectOwnServer())) throw new Error("The bundled server is unavailable.");
      console.info("[startup] Local server ready; opening event stream");
      waitForOpencode();
      await openDefaultHost();
    } else if (!(await connectOwnServer())) {
      await connectFirst();
    }
    if (!untracked(phoneSurface)) readRoutedSessionAhead();
  } catch (error) {
    if (runsOnOwnServer()) console.error("[startup] Local server startup failed", error);
    discoveryError.set(String(error));
  } finally {
    discovering.set(false);
  }
}

export async function connectWindow(request: WindowRequest): Promise<void> {
  const left = request.kind === "mini-chat" && request.server?.connection && !untracked(serverConnection).key ? request.server.host || "local" : undefined;
  if (runsOnOwnServer()) waitForOpencode();
  if (request.kind === "mini-chat" && left === undefined) return;
  if (!(await connectAppWindow(request.kind === "app" ? request.host : left).catch(() => false))) discoveryError.set("The server did not answer.");
}

/**
 * Keeps a server as the connection the phone opens and opens it; the token goes to the OS secret
 * store, never to the app's storage. The native connection can only be opened once per run.
 */
export async function connectSaved(server: string, token: string): Promise<boolean> {
  if (status().server) return false;
  await keepPhoneToken(server, token);
  await Storage.setItem(CONNECTION_KEY, JSON.stringify({ server, project: "", token: "" }));
  Data.connect(server, null, token || null);
  return true;
}

export async function forgetSavedPhoneConnection(server: string): Promise<void> {
  const saved = readConnection(await Storage.getItem(CONNECTION_KEY));
  if (saved?.server === server) await Storage.removeItem(CONNECTION_KEY);
}

export async function rememberProject(project: string): Promise<void> {
  const saved = readConnection(await Storage.getItem(CONNECTION_KEY));
  if (saved) await Storage.setItem(CONNECTION_KEY, JSON.stringify({ ...saved, project }));
}

const streamOpen = (current: Status) => current.state === "open" || serverConnection().auth;

export function createConnectedRuntimeGate(readStatus: () => Status, onOpen?: (status: Status) => void, isReady: (status: Status) => boolean = streamOpen): () => boolean {
  const opened = signal(false);
  let runtimeSetupScheduled = false;

  return () => {
    if (runtimeSetupScheduled) return opened();
    const current = readStatus();
    if (!isReady(current)) return false;
    runtimeSetupScheduled = true;
    // packages/ui's stores read the server as soon as they load, which in NSH is before the
    // connection opens; the runtime switch they listen for makes them read it again, as
    // React's stores do when the desktop app connects to its server.
    const server = current.server;
    const { key, number, ssh, files } = untracked(serverConnection);
    queueMicrotask(() => {
      switchRuntimeEndpoint({
        // The bridge (src/host/fetch.ts) sends a request only when this base is the native connection's.
        apiBaseUrl: server,
        filesBaseUrl: files,
        runtimeKey: key ? key : /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(server) ? "local" : server,
        sshForwarded: ssh,
        instance: number,
      });
      onOpen?.(current);
      opened.set(true);
    });
    return opened();
  };
}

// Read the connected project's session list alongside the deep link. The
// route still owns admission to the URL's session and its history.
export function previewConnectedProject({ server, project }: Status): void {
  const directory = normalizePath(project);
  if (hasWebSessionRoute() && directory) {
    void loadSelectedSidebarPreview(server, directory).catch(() => {});
  }
}

/**
 * The app mounts once the connection's runtime has been installed. A browser page knows its server
 * from its address, so it goes on at once, as React's: the sign-in gate, the outage screen and the
 * app itself show what the server answers, and nothing waits for the event stream.
 */
export const everConnected = platform.os === "web"
  ? createConnectedRuntimeGate(status, undefined, (current) => current.server !== "")
  : createConnectedRuntimeGate(status, previewConnectedProject);

/** The connection was asked for but never opened (the server is down or refused it). */
export function connectionFailed(): boolean {
  if (everConnected()) return false;
  const current = status();
  if (!runsOnOwnServer()) return current.state === "down";
  return Boolean(discoveryError()) || ownServerFailed(current, opencodeMayStart() && !onAnotherServer());
}

export function needsConnection(): boolean {
  const current = status();
  return current.server === "" && (PHONE || current.state === "idle");
}

export function DiscoveringScreen() {
  // The phone starts as React's mobile app does, on its startup logo (AppStartupOverlay).
  if (platform.os === "ios" || platform.os === "android") {
    return (
      <View class="flex-1 items-center justify-center bg-background">
        <OpenChamberLogo width={120} height={120} variant="splash" />
      </View>
    );
  }
  return (
    <View desktop={startScreenDrag("starting")} class="flex-1 items-center justify-center bg-background">
      <Text class="text-[13px] text-muted-foreground">{status().state === "connecting" ? "Connecting to OpenChamber…" : "Starting the local OpenChamber server…"}</Text>
    </View>
  );
}

export function ConnectScreen() {
  const reason = discoveryError() || status().error;
  const message = /\b401\b/.test(reason ?? "")
    ? "Cannot sign in to the local server."
    : "Could not start or connect to the local OpenChamber server.";
  console.error(`[startup] ${message} ${reason || ""}`);
  return (
    <View class="flex-1 items-center justify-center bg-background">
      <View class="items-center gap-4">
        <Text class="text-[13px] text-foreground">{message}</Text>
        <Button label="Retry" variant="outline" onPress={() => Application.restart()} />
      </View>
    </View>
  );
}

export function ConnectionBadge() {
  const label = () => {
    const current = status();
    const where = current.project ? ` · ${current.project}` : " · all projects";
    if (current.state === "open") return `${current.server}${where}`;
    if (current.state === "connecting") return `connecting to ${current.server}…`;
    if (current.state === "down") return `disconnected from ${current.server}: ${current.error}`;
    return current.error || current.state;
  };
  return (
    <Text testID="testbuild-connection" class={`text-xs whitespace-nowrap ${status().state === "down" ? "text-status-error" : "text-muted-foreground"}`}>
      {label()}
    </Text>
  );
}

export async function forgetConnection(): Promise<void> {
  await Storage.removeItem(CONNECTION_KEY);
  Application.restart();
}

export function WiredList(props: { onClose: () => void }) {
  const tone = (state: string) =>
    state === "wired" ? "text-status-success" : state === "partial" ? "text-status-warning" : "text-muted-foreground";
  return (
    <View class="flex-1 bg-background">
      <View desktop={{ windowDrag: windowDragEnabled() }} class="h-12 flex-row items-center justify-between border-b border-border px-4" style={{ paddingStart: Math.max(16, currentTitleBar().startInset), paddingEnd: Math.max(16, currentTitleBar().headerEnd) }}>
        <Text class="text-[14px] font-medium text-foreground">{`What works in this ${TEST_BUILD_LABEL}`}</Text>
        <Button label="Back to chat" variant="outline" size="sm" onPress={props.onClose} testID="testbuild-wired-close" />
      </View>
      <Scroll class="flex-1">
        <View class="gap-3 p-4">
          {WIRED.map((item) => (
            <View class="flex-row gap-3">
              <Text class={`w-[72px] text-[13px] font-medium ${tone(item.state)}`}>{item.state}</Text>
              <View class="flex-1 gap-0.5">
                <Text class="text-[13px] font-medium text-foreground">{item.area}</Text>
                <Text class="text-[12px] text-muted-foreground">{item.note}</Text>
              </View>
            </View>
          ))}
        </View>
      </Scroll>
    </View>
  );
}
