import { Clipboard, effect, platform, signal, untracked } from "nsh";

import { SurfaceClient, type SurfaceConnectionState, type SurfaceControlState } from "@/lib/guests/surface-client";
import { clearSurfaceViewerId, setSurfaceViewerId } from "@/lib/guests/surface-viewers";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import type { PluginContextPanelMode } from "@/lib/surfaces/modes";

import { openGuestSurfaceSocket } from "../../state/runtime-apis-bridge";
import { captureRuntimeInstance, subscribeRuntimeEndpointWillChange } from "../../state/runtime-switch";
import { GuestSurfacePane, type GuestSurfaceFrame } from "../../ui/guest-surface-pane";

const touch = platform.idiom === "phone" || platform.idiom === "pad";
const CONNECTING: SurfaceConnectionState = { status: "connecting" };
const NO_CONTROL: SurfaceControlState = { controller: "none", mine: false };
export function GuestSurfaceViewer(props: {
  mode: PluginContextPanelMode;
  guestId: string;
  installation: string;
  mayView: () => boolean;
  testID?: string;
}) {
  const frame = signal<(GuestSurfaceFrame & { seq: number }) | null>(null);
  const connection = signal<SurfaceConnectionState>(CONNECTING);
  const control = signal<SurfaceControlState>(NO_CONTROL);
  let client: SurfaceClient | null = null;
  let settledFrame: GuestSurfaceFrame | null = null;
  let ownsViewer = () => false;
  let lastSize: { width: number; height: number } | undefined;

  effect(() => {
    if (!props.mayView()) return;
    const { guestId, installation } = props;
    const currentRuntime = captureRuntimeInstance();
    let alive = true;
    let viewerId: string | undefined;
    let frameUrl: string | undefined;
    const owns = () => alive && currentRuntime() && props.mayView()
      && props.guestId === guestId && props.installation === installation;
    const clearViewer = () => {
      if (viewerId) clearSurfaceViewerId(guestId, viewerId);
      viewerId = undefined;
    };
    const viewer = new SurfaceClient(guestId, {
      onViewer: (next) => {
        if (!owns()) return;
        clearViewer();
        viewerId = next;
        setSurfaceViewerId(guestId, next);
      },
      onFrame: ({ bytes, mime, width, height, title, agentActive, seq }) => {
        if (!owns()) return;
        const previous = frameUrl;
        frameUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        frame.set({ src: frameUrl, width, height, title, agentActive, seq });
        if (previous) URL.revokeObjectURL(previous);
      },
      onConnection: (state) => {
        if (!owns()) return;
        connection.set(state);
        if (state.status !== "open") {
          clearViewer();
          settledFrame = untracked(frame);
          control.set(NO_CONTROL);
        } else if (lastSize) {
          viewer.resize(lastSize.width, lastSize.height);
        }
      },
      onControl: (state) => { if (owns()) control.set(state); },
      onClipboard: (_request, text) => {
        if (owns()) void Clipboard.writeText(text).catch(() => {});
      },
    }, {
      openSocket: () => {
        if (!owns()) throw new Error("The guest surface no longer belongs to this panel");
        return openGuestSurfaceSocket(getRuntimeUrlResolver().websocket(`/api/guests/${guestId}/surface/ws`));
      },
    });
    const stop = () => {
      if (!alive) return;
      alive = false;
      client = null;
      viewer.dispose();
      clearViewer();
      settledFrame = null;
      frame.set(null);
      if (frameUrl) URL.revokeObjectURL(frameUrl);
      connection.set(CONNECTING);
      control.set(NO_CONTROL);
    };
    const stopRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
      if (runtimeKey !== previousRuntimeKey) stop();
    });
    client = viewer;
    ownsViewer = owns;
    viewer.start();
    return () => {
      stopRuntime();
      stop();
    };
  });

  const currentClient = () => ownsViewer() ? client : null;
  return <GuestSurfacePane
    mode={props.mode}
    testID={props.testID}
    guestActive
    touch={touch}
    frame={frame()}
    connection={connection()}
    control={control()}
    onFrameSettled={(shown) => {
      const current = frame();
      if (current !== shown || settledFrame === shown) return;
      settledFrame = shown;
      currentClient()?.ack(current.seq);
    }}
    onInput={(events) => currentClient()?.sendInput(events)}
    onRequestClipboard={(id) => currentClient()?.requestClipboard(id)}
    onRelease={() => currentClient()?.release()}
    onRetry={() => currentClient()?.retry()}
    onResize={(width, height) => {
      lastSize = { width, height };
      currentClient()?.resize(width, height);
    }}
  />;
}
