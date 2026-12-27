import { platform } from "nsh";
import * as desktop from "nsh/desktop";
import type { WindowServer } from "openchamber-native";

export type MiniChatRequest = { kind: "mini-chat"; sessionId: string | null; directory: string | null; projectId: string | null; server?: WindowServer };
export type WindowRequest = { kind: "app"; host?: string } | MiniChatRequest;

export const instanceId = desktop.Instances?.id ?? 0;

function openedRequest(): WindowRequest | null {
  const data = instanceId ? desktop.Instances?.data : undefined;
  if (!data) return null;
  const request: WindowRequest = JSON.parse(data);
  return request;
}

export const windowRequest = openedRequest();

export const windowIdOf = (instance: number, request: WindowRequest): string => `${request.kind === "app" ? "window" : "mini-chat"}-${instance}`;

export const appWindowId = windowRequest ? windowIdOf(instanceId, windowRequest) : "main";

export const stopThisWindow = (): void => desktop.Instances?.stop();

export const opensWindows = (platform.os === "macos" || platform.os === "windows") && desktop.Instances !== undefined;
