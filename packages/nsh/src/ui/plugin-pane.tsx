import { effect, signal, Text, untracked, View } from "nsh";
import type { Accessor } from "nsh";
import type {
  AttachIssueRequest,
  GuestBlockCall,
  GuestHostSurface,
  GuestItem,
  GuestPopoverClosedEvent,
  GuestPopoverContext,
} from "@openchamber/sdk";
import { useGuestBadgeStore } from "@/lib/guests/badge-store";
import type { GuestFileChannel } from "@/lib/guests/file-editor-channel";
import type { GuestBackgroundAction } from "@/lib/guests/run-action";
import type { GuestStatusControlBinding } from "@/lib/guests/status-controls";
import { useGuestsStore } from "@/lib/guests/store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { pluginIdFromMode, type PluginContextPanelMode } from "@/lib/surfaces/modes";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { GuestFrameView, type GuestFrameSource } from "./guest-frame-view";
import { pluginPaneHost } from "./plugin-pane-host";

export type PluginPaneFrame = {
  src: string;
  srcDoc?: string;
  instanceKey?: string;
  status: "loading" | "ready" | "error";
  retry: () => void;
};

export type PluginPaneBridge = {
  injectedJavaScriptBeforeContentLoaded?: string;
  attach?: (send: ((data: string) => void) | null) => void;
  onLoad?: () => void;
  onMessage?: (data: string) => void;
};

export type PluginPaneProps = {
  mode: PluginContextPanelMode;
  surface?: GuestHostSurface;
  item?: GuestItem | null;
  panelOpen?: boolean;
  headless?: boolean;
  backgroundAction?: GuestBackgroundAction;
  onDismiss?: () => void;
  onAttach?: (issue: AttachIssueRequest) => void;
  onSessionStarted?: () => void;
  block?: { call: GuestBlockCall; entry: string; answer: (text: string) => Promise<void> };
  onResize?: (height: number) => void;
  onStatusControls?: (binding: GuestStatusControlBinding | null) => void;
  statusDirectory?: string | null;
  fileEditor?: { editorId: string; channel: GuestFileChannel };
  pinnedDirectory?: string;
  popover?: GuestPopoverContext;
  isActive?: () => boolean;
  onPopoverClosed?: (event: GuestPopoverClosedEvent) => void;
  onPopoverActivity?: (active: boolean) => void;
  guestActive?: boolean;
  visible?: boolean;
  frame?: PluginPaneFrame;
  bridge?: PluginPaneBridge;
  testID?: string;
};

export type PluginPaneConnection = {
  frame: Accessor<PluginPaneFrame>;
  guestActive: Accessor<boolean>;
  bridge: PluginPaneBridge;
};

function sandboxRelayDocument(html: string): string {
  const document = html.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return '<!doctype html><meta charset="utf-8">'
    + '<meta http-equiv="Content-Security-Policy" content="frame-src \'none\'">'
    + '<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;overflow:hidden}</style>'
    + `<iframe sandbox="allow-scripts" srcdoc="${document}"></iframe>`
    + '<script>const frame = document.querySelector("iframe"); const relayPort = (port) => {'
    + 'const {port1, port2} = new MessageChannel(); port.onmessage = (event) => port1.postMessage(event.data);'
    + 'port1.onmessage = (event) => port.postMessage(event.data); return port2; }; addEventListener("message", (event) => {'
    + 'if (event.source === frame.contentWindow) parent.postMessage(event.data, "*", event.ports);'
    + 'else if (event.source === parent) frame.contentWindow.postMessage(event.data, "*", event.ports.map(relayPort));'
    + '});</script>';
}

const NOT_LOADED: PluginPaneFrame = { src: "", status: "loading", retry: () => {} };

const TRANSPARENT_SURFACES = new Set<GuestHostSurface>(["dialog", "status", "popover", "block"]);

const KEEPS_FRAME_WITHOUT_ENTRY = new Set<GuestHostSurface>(["status", "file", "popover", "block", "page"]);

export function PluginPane(props: PluginPaneProps) {
  const connect = pluginPaneHost();
  const connection = props.frame === undefined && props.bridge === undefined && connect ? connect(props) : null;
  const frame = () => props.frame ?? connection?.frame() ?? NOT_LOADED;
  const bridge = () => props.bridge ?? connection?.bridge;
  const surface = () => props.surface ?? "panel";
  const guestId = () => pluginIdFromMode(props.mode);
  const guest = select(useGuestsStore, (state) => state.guests.find((entry) => entry.id === guestId()) ?? null);
  const catalogStatus = select(useGuestsStore, (state) => state.status);
  const guestEnabled = () => (guest() ? (props.guestActive ?? connection?.guestActive() ?? true) : true);

  const loadFailed = signal<string | null>(null);
  const runtimeKey = () => getRuntimeKey();

  effect(() => {
    if (surface() === "panel" && !props.headless && props.visible !== false) useGuestBadgeStore.getState().clearBadge(guestId());
  });

  effect(() => {
    if (guest() && !guestEnabled()) props.onDismiss?.();
  });

  effect(() => {
    if (props.headless || KEEPS_FRAME_WITHOUT_ENTRY.has(surface()) || catalogStatus() !== "ready" || guest()?.entry) return;
    props.onDismiss?.();
  });

  return () => {
    const current = guest();
    const status = catalogStatus();
    const shown = frame();
    const instanceKey = JSON.stringify([runtimeKey(), guestId(), shown.instanceKey, shown.src]);
    const failed = loadFailed() === instanceKey || shown.status === "error";
    if (!current && status !== "ready" && status !== "error") return null;
    if (!current || failed || shown.status !== "ready" || (!shown.src && !shown.srcDoc)) {
      return (
        <View testID={props.testID} class="h-full flex-row items-center justify-center gap-3 px-6 text-[14px] leading-[20px] text-muted-foreground">
          <Text testID={props.testID ? `${props.testID}-message` : undefined} class="min-w-0 shrink text-center">
            {current && !failed && shown.status === "loading"
              ? t("common.loading")
              : t(surface() === "block" ? "contextPanel.plugin.blockLoadFailed" : "contextPanel.plugin.loadFailed")}
          </Text>
          {current && failed ? (
            <Button testID={props.testID ? `${props.testID}-retry` : undefined} variant="outline" size="sm" label={t("terminalView.actions.tryAgain")} onPress={() => {
              loadFailed.set(null);
              shown.retry();
            }} />
          ) : null}
        </View>
      );
    }
    if (!guestEnabled()) return null;
    return (
      <Each of={[{ instanceKey, shown }]} key={(entry) => entry.instanceKey}>
        {(entry) => {
          const document = untracked(entry).shown;
          const source: GuestFrameSource = document.srcDoc === undefined
            ? { kind: "url", url: document.src }
            : { kind: "document", html: props.bridge ? document.srcDoc : sandboxRelayDocument(document.srcDoc) };
          return <GuestFrameView
            testID={props.testID}
            source={source}
            name={current.name}
            bridge={bridge()}
            class={cx("h-full w-full min-h-0 min-w-0 overflow-hidden", TRANSPARENT_SURFACES.has(surface()) ? "bg-transparent" : "bg-surface-background", props.visible === false && "pointer-events-none opacity-0")}
            onError={() => loadFailed.set(instanceKey)}
          />;
        }}
      </Each>
    );
  };
}
