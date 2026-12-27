import { Notifications, platform, untracked } from "nsh";
import { createWebAPIs } from "@web/api";
import { Routes, WebFileDownload } from "openchamber-native";

import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { NotificationPayload, NotificationsAPI, RuntimeAPIs } from "@/lib/api/types";
import { disposeTerminalInputTransport, setTerminalSocketOpener } from "@/lib/terminalApi";
import type { RelayTunnelWebSocket } from "@/lib/relay/tunnel-client";
import { getActiveRelayTunnel } from "@/lib/relay/runtime-tunnel";
import { openRuntimeWebSocket } from "@/lib/relay/runtime-socket";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { serverConnection } from "../app/connection/server-connection";
import { desktopBridge } from "../desktop";
import { linkRuntimeKey } from "../desktop/links";
import { pickThemeFile } from "../desktop/theme-file";
import { status } from "../sources/desktop-data";
import { provide, provideToEveryHook } from "./hooks/use-hook";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey, subscribeRuntimeEndpointWillChange, subscribeRuntimeInstanceEnded } from "./runtime-switch";
import { terminalTrace, terminalTraceBytes, terminalTraceRuntime, terminalTraceUrl, traceInputAllowed } from "../testbuild/terminal-trace";


const notifications: NotificationsAPI = {
  async notifyAgentCompletion(payload?: NotificationPayload) {
    if ((await Notifications.permission()) !== "granted") return false;
    const shell = desktopBridge();
    if (shell) {
      await shell.invoke("desktop_notify", {
        title: payload?.title,
        body: payload?.body,
        tag: payload?.tag,
        kind: payload?.kind,
        sessionId: payload?.sessionId,
        messageId: payload?.messageId,
        directory: payload?.directory,
        itemUrl: payload?.itemUrl,
        workflowRunId: payload?.workflowRunId,
        runtimeKey: payload?.runtimeKey || linkRuntimeKey(status().server),
        requireHidden: payload?.requireHidden,
      });
      return true;
    }
    return Notifications.show({
      id: payload?.tag ?? payload?.sessionId ?? "agent-completion",
      title: payload?.title ?? "OpenChamber",
      body: payload?.body ?? null,
    });
  },
  canNotify: async () => (await Notifications.permission()) === "granted",
};

const themeFiles: NonNullable<RuntimeAPIs["themeFiles"]> = {
  async pick() {
    return { status: "picked", file: await pickThemeFile() };
  },
};

const phone = platform.os === "ios" || platform.os === "android";
const terminalWritePrefix = '{"t":"write",';

function isTerminalWriteFrame(frame: string | Uint8Array): boolean {
  if (frame instanceof Uint8Array) {
    return frame[0] === 1 && new TextDecoder().decode(frame.subarray(1, 1 + terminalWritePrefix.length)) === terminalWritePrefix;
  }
  return frame.startsWith(terminalWritePrefix);
}

type SocketKind = "terminal" | "guest-surface" | "dictation";

const connectSocket = {
  terminal: (url: string, connection: number) => Routes.terminalSocket(url, connection),
  "guest-surface": (url: string, connection: number) => Routes.guestSurfaceSocket(url, connection),
  dictation: (url: string, connection: number) => Routes.dictationSocket(url, connection),
};

export function openConnectedSocket(url: string, kind: SocketKind): RelayTunnelWebSocket {
  const currentRuntime = captureRuntimeInstance();
  const server = untracked(serverConnection).number;
  const trace = kind === "terminal" ? terminalTrace() : undefined;
  const safeUrl = trace ? terminalTraceUrl(url) : undefined;
  if (trace) {
    const parsed = URL.canParse(url) ? new URL(url) : null;
    const apiBase = terminalTraceUrl(getRuntimeApiBaseUrl());
    trace.log("stream.connect", {
      url: safeUrl,
      apiBase,
      runtime: terminalTraceRuntime(getRuntimeKey()),
      matchesApiOrigin: apiBase !== null && parsed?.origin.replace(/^ws/, "http") === new URL(apiBase).origin,
      auth: parsed?.searchParams.has("oc_url_token") ? "url-token" : "no-url-token",
      transport: "native-websocket",
    });
  }
  let connection: Awaited<ReturnType<typeof Routes.terminalSocket>> | null = null;
  let state = 0;
  let phase = "upgrade";
  let written = Promise.resolve();
  const finish = (code: number, reason = "") => {
    if (state === 3) return;
    state = 3;
    forgetInstanceEnd();
    trace?.log("stream.close", { url: safeUrl, code });
    socket.onclose?.({ code, reason });
  };
  const fail = (operation: string) => {
    if (state === 3) return;
    trace?.log("stream.error", { url: safeUrl, operation, code: connection?.closeCode ?? null });
    socket.onerror?.();
    socket.close();
  };
  const socket: RelayTunnelWebSocket = {
    get readyState() { return state; },
    binaryType: "arraybuffer",
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(data) {
      if (state !== 1 || !connection) return;
      const frame = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : data;
      const open = connection;
      const sending = written.then(() => open.write(frame));
      written = sending;
      const inputTrace = kind === "terminal" ? terminalTrace() : undefined;
      if (inputTrace && isTerminalWriteFrame(frame)) {
        inputTrace.inputSeen = true;
        if (!traceInputAllowed(inputTrace, "input.socket")) { void sending.catch(() => fail("write")); return; }
        void sending.then(() => inputTrace.log("input.socket", {
          url: safeUrl ?? terminalTraceUrl(url),
          frameBytes: frame instanceof Uint8Array ? frame.byteLength : terminalTraceBytes(frame),
        }), () => fail("write"));
      } else {
        void sending.catch(() => fail("write"));
      }
    },
    close(code = 1000, reason = "") {
      if (state >= 2) return;
      state = 2;
      if (!connection) { finish(code, reason); return; }
      const open = connection;
      void written.catch(() => undefined).then(() => open.close(code, reason)).then(() => finish(code, reason), () => finish(1006));
    },
  };
  const forgetInstanceEnd = subscribeRuntimeInstanceEnded(() => socket.close());
  void (async () => {
    connection = await connectSocket[kind](url, server);
    if (state !== 0 || !currentRuntime()) {
      await connection.close();
      finish(1000);
      return;
    }
    state = 1;
    phase = "read";
    trace?.log("stream.open", { url: safeUrl, code: 101 });
    socket.onopen?.();
    let frames = 0;
    while (state === 1) {
      const frame = await connection.read();
      if (frame === null) {
        finish(connection.closeCode ?? 1006, connection.closeReason ?? "");
        return;
      }
      if (state !== 1) return;
      const data = frame instanceof Uint8Array ? Uint8Array.from(frame).buffer : frame;
      if (trace && frames < 5) {
        trace.log("stream.frame", { url: safeUrl, count: ++frames, bytes: data instanceof ArrayBuffer ? data.byteLength : terminalTraceBytes(data) });
      }
      socket.onmessage?.({ data });
    }
  })().catch(() => fail(phase));
  return socket;
}

let guestSurfaceSocketOpener = (url: string): RelayTunnelWebSocket =>
  getActiveRelayTunnel() ? openRuntimeWebSocket(url) : openConnectedSocket(url, "guest-surface");

export function setGuestSurfaceSocketOpener(opener: typeof guestSurfaceSocketOpener): void {
  guestSurfaceSocketOpener = opener;
}

export function openGuestSurfaceSocket(url: string): RelayTunnelWebSocket {
  return guestSurfaceSocketOpener(url);
}

export function bridgeRuntimeAPIs(): RuntimeAPIs {
  const saveFileDownload = phone ? undefined : desktopBridge()?.saveFileDownload;
  const web = createWebAPIs({
    urls: getRuntimeUrlResolver(),
    saveFileDownload,
    browserFileDownload: platform.os === "web" && WebFileDownload.available() ? {
      downloadBytes: WebFileDownload.downloadBytes,
    } : undefined,
  });
  setTerminalSocketOpener((url) => openConnectedSocket(url, "terminal"));
  subscribeRuntimeEndpointWillChange(disposeTerminalInputTransport);
  const apis: RuntimeAPIs = {
    ...web,
    themeFiles,
    runtime: { platform: "web", isDesktop: false, isVSCode: false, label: phone ? "nsh-mobile" : "nsh-desktop" },
    notifications,
  };
  registerRuntimeAPIs(apis);
  provideToEveryHook(provide(RuntimeAPIContext, () => apis));
  return apis;
}
