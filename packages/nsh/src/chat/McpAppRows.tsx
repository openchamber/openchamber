import { cleanup, colorScheme, effect, platform, signal, Text, View, WebView } from "nsh";
import type { WebViewRef } from "nsh";
import { z } from "zod";

import {
  createMcpAppBridge, MCP_APP_INITIAL_HEIGHT, MCP_APP_MAX_HEIGHT, MCP_APP_SANDBOX,
  mcpAppDocument, readMcpAppMessage, type McpAppDocument, type McpAppHostContext,
} from "@/lib/mcpApps/host";
import { callMcpAppTool, readExperimentalFlags, readMcpAppResource } from "@/lib/opencode/mcp-app-calls";
import type { McpAppView } from "@/lib/opencode/mcp-apps";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { openExternalUrl, openMailtoUrl } from "@/lib/url";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Target = { sessionID: string; directory: string; server: string };
type Load = { status: "loading" | "hidden" | "failed" } | { status: "ready"; document: McpAppDocument };
const relayMessage = z.object({ activated: z.boolean(), data: z.unknown() });

function relayDocument(html: string): string {
  const escaped = html.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<!doctype html><meta charset="utf-8"><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style>
    <iframe sandbox="${MCP_APP_SANDBOX}" referrerpolicy="no-referrer" srcdoc="${escaped}"></iframe>
    <script>
      const frame = document.querySelector('iframe');
      window.deliverMcpAppMessage = message => frame.contentWindow.postMessage(message, '*');
      addEventListener('message', event => {
        if (event.source !== frame.contentWindow) return;
        window.nsh.postMessage(JSON.stringify({data:event.data,activated:navigator.userActivation?.isActive === true}));
      });
    </script>`;
}

export function McpAppRow(props: { view: McpAppView; sessionID: string; directory: string }) {
  const state = signal<Load>({ status: "loading" });
  const attempt = signal(0);
  const target = (): Target => ({ sessionID: props.sessionID, directory: props.directory, server: props.view.server });
  let cancelLoad: (() => void) | undefined;
  cleanup(() => cancelLoad?.());
  effect(() => {
    attempt();
    cancelLoad?.();
    const controller = new AbortController();
    cancelLoad = () => controller.abort();
    const current = captureRuntimeInstance();
    const destination = target();
    const uri = props.view.resourceUri;
    const set = (load: Load) => {
      if (current() && !controller.signal.aborted) state.set(load);
    };
    set({ status: "loading" });
    void readExperimentalFlags(destination.directory).then(async (flags) => {
      if (!current() || controller.signal.aborted) return;
      if (flags.mcp_apps !== true) { set({ status: "hidden" }); return; }
      const resource = await readMcpAppResource({ ...destination, uri }, controller.signal);
      const document = mcpAppDocument(resource, uri);
      set(document ? { status: "ready", document } : { status: "failed" });
    }).catch(() => set({ status: "failed" }));
  });
  return () => {
    const load = state();
    if (load.status === "hidden") return null;
    if (load.status === "ready") return <McpAppFrame document={load.document} view={props.view} target={target()} />;
    return <View class="flex-row items-center gap-2">
      <Text class="text-muted-foreground">{t(load.status === "failed" ? "chat.mcpApp.failed" : "chat.mcpApp.loading", { server: props.view.server })}</Text>
      {load.status === "failed" ? <Button size="xs" variant="ghost" onPress={() => attempt.update((value) => value + 1)}>{t("chat.mcpApp.retry")}</Button> : null}
    </View>;
  };
}

function McpAppFrame(props: { document: McpAppDocument; view: McpAppView; target: Target }) {
  const height = signal(MCP_APP_INITIAL_HEIGHT);
  const controller = new AbortController();
  const current = captureRuntimeInstance();
  let frame: WebViewRef | undefined;
  let activated = false;
  const target = props.target;
  const bound = () => {
    if (!current() || controller.signal.aborted) throw new Error("MCP app session closed");
    return target;
  };
  const context = (): McpAppHostContext => {
    const settings = useUIStore.getState();
    const intl = Intl.DateTimeFormat().resolvedOptions();
    return {
      theme: colorScheme() === "dark" ? "dark" : "light", styles: { variables: {} },
      displayMode: "inline", availableDisplayModes: ["inline"], containerDimensions: { height: height(), maxHeight: MCP_APP_MAX_HEIGHT },
      locale: intl.locale, timeZone: intl.timeZone, platform: settings.isMobile ? "mobile" : platform.os === "web" ? "web" : "desktop",
      deviceCapabilities: { touch: settings.isMobile, hover: !settings.isMobile },
    };
  };
  const bridge = createMcpAppBridge({
    document: props.document, view: props.view,
    post(message) {
      if (current() && !controller.signal.aborted) frame?.injectJavaScript(`window.deliverMcpAppMessage(${JSON.stringify(message)})`);
    },
    host: {
      version: "0.9.0", context, userActivated: () => activated,
      call: (name, args) => callMcpAppTool({ ...bound(), name, arguments: args }, controller.signal),
      read: (uri) => readMcpAppResource({ ...bound(), uri }, controller.signal),
      resize: (next) => height.set(Math.min(Math.max(Math.ceil(next), 0), MCP_APP_MAX_HEIGHT)),
      requestDisplayMode: () => "inline",
      log: () => {},
      openLink: (url) => { if (url.startsWith("mailto:")) void openMailtoUrl(url); else void openExternalUrl(url); },
      message(text) {
        const currentID = useSessionUIStore.getState().currentSessionId;
        useInputStore.getState().setPendingInputText(text, "append", currentID === target.sessionID ? null : target.sessionID);
        toast.success(t("chat.mcpApp.messageAdded", { server: target.server }));
      },
    },
  });
  cleanup(() => { bridge.teardown(); controller.abort(); frame = undefined; });
  return <WebView
    testID="mcp-app-card"
    ref={(view) => { frame = view; }}
    accessibilityLabel={t("chat.mcpApp.title", { server: target.server })}
    html={relayDocument(props.document.html)}
    allowNavigation={[]}
    incognito
    javaScriptEnabled
    style={{ height: height() }}
    onMessage={({ data }) => {
      if (!current() || controller.signal.aborted) return;
      let raw: unknown;
      try { raw = JSON.parse(data); } catch { return; }
      const envelope = relayMessage.safeParse(raw);
      if (!envelope.success) return;
      // SAFETY: readMcpAppMessage reads only the event's data and checks its shape.
      const message = readMcpAppMessage({ data: envelope.data.data } as Parameters<typeof readMcpAppMessage>[0]);
      if (!message) return;
      activated = envelope.data.activated;
      try { void bridge.receive(message); } finally { activated = false; }
    }}
  />;
}
