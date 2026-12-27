import { BrowserNative, DevTunnel } from "openchamber-native";
import { z } from "zod";

import { subscribeRuntimeInstanceEnded } from "../state/runtime-switch";
import type { DesktopArgs } from "./bridge";
import type { DesktopValue } from "./shell";

const PREVIEW_HOST = "openchamber-preview.localhost";
const SPACE_PARTITION = "openchamber-space-preview:";
const spaceId = z.string().regex(/^[0-9a-f]{12}$/);
const upstreamKey = z.string().regex(/^(?:host|(?:space|node):[0-9a-f]{12})$/);
const remotePort = z.number().int().min(1).max(65535);
const openRequest = z.object({
  baseUrl: z.string().trim().min(1, "baseUrl is required"),
  port: remotePort,
  upstream: upstreamKey.nullable().optional(),
  spaceId: spaceId.nullable().optional(),
  relay: z.boolean().catch(false),
  targetKey: z.string().trim().catch(""),
  requestHeaders: z.record(z.string(), z.string()).catch({}),
  clientToken: z.string().catch(""),
});
const closeRequest = z.object({
  baseUrl: z.string().trim().catch(""),
  port: z.number().int().catch(0),
  upstream: upstreamKey.nullable().optional(),
  spaceId: spaceId.nullable().optional(),
});
const openedSchema = z.object({ localPort: remotePort, reused: z.boolean() });

export type RelayMessage = { type: "connect" | "ready" | "data" | "close"; data?: Uint8Array | ArrayBuffer };
export type RelayTunnelEvent = { connectionId: string; remotePort: number; upstream: string; message: RelayMessage };
const relayBytes = z.union([z.instanceof(Uint8Array), z.instanceof(ArrayBuffer).transform((bytes) => new Uint8Array(bytes))]);
const relayMessageSchema = z.object({ type: z.enum(["ready", "data", "close"]), data: relayBytes.optional() });

type TunnelTarget = { upstream: string; spaceId: string | null };

function tunnelTarget(upstream: string | null | undefined, space: string | null | undefined): TunnelTarget {
  if (upstream) {
    const match = /^space:([0-9a-f]{12})$/.exec(upstream);
    return { upstream, spaceId: match ? match[1] : null };
  }
  return space ? { upstream: `space:${space}`, spaceId: space } : { upstream: "host", spaceId: null };
}

const spacePorts = new Map<string, Set<number>>();
const spaceChains = new Map<string, Promise<void>>();

function applySpacePreview(space: string): Promise<void> {
  const ports = [...(spacePorts.get(space) ?? [])];
  const allowed = JSON.stringify(ports.flatMap((port) => [`http://${PREVIEW_HOST}:${port}/`, `ws://${PREVIEW_HOST}:${port}/`]));
  const previous = spaceChains.get(space) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => BrowserNative.restrictPartition(`${SPACE_PARTITION}${space}`, allowed));
  spaceChains.set(space, next);
  return next;
}

function addSpacePort(space: string, port: number): Promise<void> {
  const ports = spacePorts.get(space) ?? new Set<number>();
  ports.add(port);
  spacePorts.set(space, ports);
  return applySpacePreview(space);
}

function dropSpacePort(space: string, port: number): Promise<void> {
  if (!spacePorts.get(space)?.delete(port)) return Promise.resolve();
  return applySpacePreview(space);
}

subscribeRuntimeInstanceEnded(() => {
  for (const [space, ports] of spacePorts) {
    if (ports.size === 0) continue;
    ports.clear();
    void applySpacePreview(space).catch((error: Error) => console.warn(`[desktop] space preview rules: ${error.message}`));
  }
});

const closedPorts = z.array(remotePort);

function closeRelayTunnels(windowId: string): number {
  const ports = closedPorts.parse(JSON.parse(DevTunnel.closeRelayForWindow(windowId)));
  for (const [space, open] of spacePorts) {
    if (ports.some((port) => open.has(port))) {
      for (const port of ports) open.delete(port);
      void applySpacePreview(space).catch((error: Error) => console.warn(`[desktop] space preview rules: ${error.message}`));
    }
  }
  return ports.length;
}

const relayHandlers = new Map<string, (event: RelayTunnelEvent) => void>();
const relayPumps = new Set<string>();

async function pumpRelayEvents(windowId: string): Promise<void> {
  for (;;) {
    const event = await DevTunnel.nextRelayEvent(windowId);
    const kind = z.enum(["connect", "data", "close"]).safeParse(event.kind);
    if (!kind.success) continue;
    relayHandlers.get(event.window)?.({
      connectionId: event.connectionId,
      remotePort: event.remotePort,
      upstream: event.upstream,
      message: kind.data === "data" ? { type: "data", data: event.data } : { type: kind.data },
    });
  }
}

export function forgetRelayWindow(windowId: string): void {
  relayHandlers.delete(windowId);
  closeRelayTunnels(windowId);
}

export function relayTunnelBridge(windowId: string) {
  return {
    relayDevTunnelListen(handler: (event: RelayTunnelEvent) => void): void {
      relayHandlers.set(windowId, handler);
      if (relayPumps.has(windowId)) return;
      relayPumps.add(windowId);
      void pumpRelayEvents(windowId);
    },
    relayDevTunnelPost(connectionId: string, message: RelayMessage): void {
      const parsed = relayMessageSchema.safeParse(message);
      if (!parsed.success) return;
      DevTunnel.relayPost(windowId, connectionId, parsed.data.type, parsed.data.data ?? new Uint8Array());
    },
  };
}

export function tunnelCommands(windowId: string): Map<string, (args: DesktopArgs) => Promise<DesktopValue>> {
  const commands = new Map<string, (args: DesktopArgs) => Promise<DesktopValue>>([
    ["desktop_dev_tunnel_open", async (args) => {
      const request = openRequest.parse(args);
      const target = tunnelTarget(request.upstream, request.spaceId);
      if (request.relay) {
        if (!request.targetKey) throw new Error("A relay target key is required");
        const opened = openedSchema.parse(JSON.parse(DevTunnel.openRelay(windowId, request.targetKey, request.port, target.upstream)));
        if (target.spaceId) await addSpacePort(target.spaceId, opened.localPort);
        return opened;
      }
      const headers = request.clientToken ? { ...request.requestHeaders, Authorization: `Bearer ${request.clientToken}` } : request.requestHeaders;
      const opened = openedSchema.parse(JSON.parse(DevTunnel.open(request.baseUrl, request.port, target.upstream, JSON.stringify(headers))));
      if (target.spaceId) await addSpacePort(target.spaceId, opened.localPort);
      return { ...opened, url: `http://${PREVIEW_HOST}:${opened.localPort}/` };
    }],
    ["desktop_dev_tunnel_close", async (args) => {
      const request = closeRequest.parse(args);
      if (!request.baseUrl || request.port <= 0) return { closed: false };
      const target = tunnelTarget(request.upstream, request.spaceId);
      const localPort = DevTunnel.close(request.baseUrl, request.port, target.upstream);
      if (localPort === null) return { closed: false };
      if (target.spaceId) await dropSpacePort(target.spaceId, localPort);
      return { closed: true };
    }],
    ["desktop_relay_dev_tunnel_close_all", async () => ({ closed: closeRelayTunnels(windowId) })],
  ]);
  if (BrowserNative.engineDrafts()) {
    commands.set("desktop_space_preview_prepare", async (args) => {
      const request = z.object({ spaceId }).safeParse(args);
      if (!request.success) throw new Error("A valid space id is required");
      await applySpacePreview(request.data.spaceId);
      return { ready: true };
    });
  }
  return commands;
}
