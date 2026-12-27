import { cleanup, effect, platform, signal, untracked } from "nsh";
import { BrowserNative } from "openchamber-native";
import type { Accessor, WebViewRef } from "nsh";

import type { BrowserColorScheme } from "@/components/browser/BrowserDeviceBar";
import type { BrowserAuthRequest, BrowserCredentials } from "@/hooks/useBrowserAuthRequests";
import { spaceIdOfLocation } from "@/lib/locations/location";
import { useUIStore } from "@/stores/useUIStore";

import { desktopBridge } from "../../desktop";
import { instanceId } from "../../desktop/window-request";
import { browserAuthRequestSchema, browserOpenTabSchema, registerBrowserPage } from "../../desktop/browser";

const BROWSER_PARTITION = "persist:openchamber-browser";
const AGENT_BROWSER_PARTITION = "persist:openchamber-browser-agent";

export const partitionStoresAvailable = platform.os === "macos";

export function usesOwnStore(partition: string): boolean {
  return partition !== BROWSER_PARTITION;
}

export function browserPartitionOf(directory: string, agentProfile: boolean): string {
  const spaceId = spaceIdOfLocation(directory);
  if (spaceId) return `openchamber-space-preview:${spaceId}`;
  return agentProfile ? AGENT_BROWSER_PARTITION : BROWSER_PARTITION;
}

let nextPageId = instanceId * 1_000_000 + 1;

export type DesktopBrowserPage = {
  onWebView: (page: { ref: WebViewRef; url: () => string }) => void;
  authRequest: Accessor<BrowserAuthRequest | null>;
  onAuthAnswer: (credentials: BrowserCredentials | null) => void;
  onClearBrowsingData: (what: "cookies" | "cache") => void;
  onColorSchemeChange: (scheme: BrowserColorScheme) => void;
  onHardReload: () => void;
  onZoom: (factor: number) => void;
  onOpenDevTools: () => void;
  page: () => WebViewRef | null;
  sessionReady: Accessor<boolean>;
  sessionFailed: Accessor<boolean>;
};

export type DesktopBrowserPageOptions = {
  partition: string;
  directory: Accessor<string>;
  ownerSessionId: string | null;
  usesUserLogins: boolean;
};

export function desktopBrowserPage(options: DesktopBrowserPageOptions): DesktopBrowserPage | null {
  const bridge = desktopBridge();
  if (!bridge) return null;
  const id = nextPageId;
  nextPageId += 1;
  const authRequest = signal<BrowserAuthRequest | null>(null);
  let unregister: (() => void) | null = null;
  let page: WebViewRef | null = null;
  const spaceId = spaceIdOfLocation(untracked(options.directory));
  const sessionReady = signal(spaceId === null);
  const sessionFailed = signal(false);
  if (spaceId !== null) {
    let live = true;
    cleanup(() => { live = false; });
    void bridge.invoke("desktop_space_preview_prepare", { spaceId }).then(
      () => { if (live) sessionReady.set(true); },
      () => { if (live) sessionFailed.set(true); },
    );
  }
  const run = (step: (ref: WebViewRef) => Promise<void>) => {
    if (page) void step(page).catch((error: Error) => console.warn(`[desktop] browser page: ${error.message}`));
  };
  cleanup(() => unregister?.());

  effect(() => {
    const onAuth = (event: Event) => {
      const request = browserAuthRequestSchema.safeParse(event instanceof CustomEvent ? event.detail : null);
      if (!request.success || request.data.webContentsId !== id) return;
      const { requestId, webContentsId, url, retry } = request.data;
      authRequest.set({ requestId, webContentsId, url, retry });
    };
    const onOpenTab = (event: Event) => {
      const request = browserOpenTabSchema.safeParse(event instanceof CustomEvent ? event.detail : null);
      if (!request.success || request.data.webContentsId !== id) return;
      const directory = untracked(options.directory);
      const sessionId = request.data.sessionId ?? options.ownerSessionId;
      const store = useUIStore.getState();
      if (sessionId !== null) {
        store.openAgentBrowserTab(directory, request.data.url, sessionId, { usesUserLogins: options.ownerSessionId === null || options.usesUserLogins });
      } else {
        store.openContextBrowser(directory, request.data.url, { reveal: !request.data.background });
      }
    };
    window.addEventListener("openchamber:browser-panel-auth-request", onAuth);
    window.addEventListener("openchamber:browser-panel-open-tab", onOpenTab);
    return () => {
      window.removeEventListener("openchamber:browser-panel-auth-request", onAuth);
      window.removeEventListener("openchamber:browser-panel-open-tab", onOpenTab);
    };
  });

  return {
    onWebView: ({ ref, url }) => {
      unregister?.();
      page = ref;
      unregister = registerBrowserPage(id, {
        ref,
        url,
        partition: options.partition,
        setColorScheme: (scheme) => ref.setColorScheme(scheme),
      });
    },
    authRequest,
    onAuthAnswer: (credentials) => {
      const request = untracked(authRequest);
      authRequest.set(null);
      if (request) void bridge.invoke("desktop_browser_auth_respond", { requestId: request.requestId, credentials });
    },
    onClearBrowsingData: (what) => {
      void bridge.invoke("desktop_browser_clear_data", { partition: options.partition, cookies: what === "cookies", cache: what === "cache" });
    },
    onColorSchemeChange: (scheme) => {
      void bridge.invoke("desktop_browser_set_color_scheme", { webContentsId: id, scheme });
    },
    onHardReload: () => run((ref) => BrowserNative.hardReloadPage(ref)),
    onZoom: (factor) => run((ref) => BrowserNative.setPageZoom(ref, factor)),
    onOpenDevTools: () => run((ref) => BrowserNative.inspectPage(ref)),
    page: () => page,
    sessionReady,
    sessionFailed,
  };
}
