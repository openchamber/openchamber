import { useCallback, useLayoutEffect, useState } from "react";
import type { SurfaceHostMessage } from "@openchamber/sdk/schemas";

import { GuestSurfacePane } from "@/components/layout/GuestSurfacePane";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider } from "@/lib/i18n";
import { setRuntimeUrlAuthToken } from "@/lib/runtime-auth";

import {
  GUEST_SURFACE_FRAME,
  guestSurfacePaneGuests,
  guestSurfacePaneStates,
  type GuestSurfacePaneState,
} from "../../../src/ui/guest-surface-pane.states";
import { Tag, Tagger } from "./tag";

const SOCKET_PATH = /\/api\/guests\/([^/]+)\/surface\/ws/;

const frameBytes = (): ArrayBuffer => {
  const binary = atob(GUEST_SURFACE_FRAME.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
};

const scripts = new Map(guestSurfacePaneStates.map((state) => [state.guestId, state]));
const connections = new Map<string, number>();

class FixtureSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  binaryType: BinaryType = "blob";
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  constructor(url: string) {
    const guestId = SOCKET_PATH.exec(new URL(url, location.href).pathname)?.[1] ?? "";
    const state = scripts.get(guestId);
    const count = (connections.get(guestId) ?? 0) + 1;
    connections.set(guestId, count);
    if (!state || state.connection === "pending" || (state.connection === "lost" && count > 1)) return;
    setTimeout(() => this.play(state), 0);
  }

  private play(state: GuestSurfacePaneState) {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
    if (state.connection === "lost") {
      this.readyState = 3;
      this.onclose?.(new CloseEvent("close", { code: 1006 }));
      return;
    }
    this.message({ type: "hello", viewerId: `viewer-${state.guestId}` });
    if (state.ended) {
      this.message({ type: "ended", reason: state.ended });
      return;
    }
    if (state.control) this.message({ type: "control", controller: state.control.controller, mine: state.control.mine });
    if (state.frame) {
      const bytes = frameBytes();
      const frame: Extract<SurfaceHostMessage, { type: "frame" }> = {
        type: "frame",
        seq: 1,
        width: GUEST_SURFACE_FRAME.width,
        height: GUEST_SURFACE_FRAME.height,
        mime: GUEST_SURFACE_FRAME.mime,
        bytes: bytes.byteLength,
        agentActive: state.frame.agentActive,
      };
      if (state.frame.title) frame.title = state.frame.title;
      this.message(frame);
      this.onmessage?.(new MessageEvent("message", { data: bytes }));
    }
  }

  private message(body: SurfaceHostMessage) {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(body) }));
  }

  send() {}

  close() {
    this.readyState = 3;
  }
}

const tag = (element: Element | null | undefined, id: string, on = true) => {
  if (!element) return;
  if (on) element.setAttribute("data-testid", id);
  else if (element.getAttribute("data-testid") === id) element.removeAttribute("data-testid");
};

export function GuestSurfacePaneFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.WebSocket;
    Object.defineProperty(window, "WebSocket", { value: FixtureSocket, configurable: true, writable: true });
    setRuntimeUrlAuthToken("guest-surface-pane-fixture", Date.now() + 3_600_000);
    useGuestsStore.setState({ guests: guestSurfacePaneGuests() });
    setReady(true);
    return () => {
      Object.defineProperty(window, "WebSocket", { value: original, configurable: true, writable: true });
    };
  }, []);

  const apply = useCallback((root: HTMLElement) => {
    for (const state of guestSurfacePaneStates) {
      const pane = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
      if (!pane || pane.children.length < 2) continue;
      const [header, surface] = Array.from(pane.children);
      tag(header, `${state.id}-header`);
      tag(header?.children[0], `${state.id}-title`);
      tag(header?.children[1], `${state.id}-status`);
      const buttons = header ? Array.from(header.querySelectorAll("button")) : [];
      const mine = state.control?.controller === "user" && state.control.mine;
      if (mine) tag(buttons[0], `${state.id}-hand-back`);
      if (state.ended) tag(buttons[buttons.length - 1], `${state.id}-retry`);
      tag(surface, `${state.id}-pane`);
      const canvas = surface?.querySelector("canvas");
      tag(canvas, `${state.id}-canvas`, canvas ? !canvas.classList.contains("hidden") : false);
      tag(surface?.querySelector("div"), `${state.id}-overlay`);
    }
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {guestSurfacePaneStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <Tag id={state.id}>
                <GuestSurfacePane mode={`plugin:${state.guestId}`} />
              </Tag>
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
