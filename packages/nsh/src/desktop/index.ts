import { platform } from "nsh";
import { currentWindow, type MenuItem } from "nsh/desktop";

import { createDesktopBridge, desktopIdentity, type DesktopBridge, type DesktopIdentity } from "./bridge";
import type { LocalServer } from "./server";
import { forgetRelayWindow } from "./tunnels";
import { DesktopShell, type DesktopPlatform, type DesktopShellOptions } from "./shell";

export type { DesktopArgs, DesktopBridge, DesktopIdentity } from "./bridge";
export type { DesktopEvent, DesktopValue } from "./shell";
export type { LocalServer } from "./server";

const bridges = new Map<string, DesktopBridge>();
let shell: DesktopShell | null = null;

function desktopPlatform(): DesktopPlatform | null {
  const os = platform.os;
  return os === "macos" || os === "windows" || os === "linux" ? os : null;
}

export function startDesktopShell(options: Omit<DesktopShellOptions, "platform"> = {}): DesktopShell | null {
  if (shell) return shell;
  const os = desktopPlatform();
  if (!os) return null;
  const started = new DesktopShell({ ...options, platform: os });
  shell = started;
  started.quitSignal.addEventListener("abort", () => started.emitAll("openchamber:quitting", true));
  started.start();
  return started;
}

export function useDesktopBridge(): DesktopBridge | null {
  if (!shell) return null;
  const window = currentWindow();
  const bridge = createDesktopBridge(shell, window);
  bridges.set(window.id, bridge);
  window.on("close", () => {
    forgetRelayWindow(window.id);
    if (bridges.get(window.id) === bridge) bridges.delete(window.id);
  });
  return bridge;
}

export function desktopBridgeFor(windowId: string): DesktopBridge | null {
  return bridges.get(windowId) ?? null;
}

export function configureDesktopMenu(offer: { offered: ReadonlySet<string>; appItems: readonly MenuItem[] }): void {
  shell?.setMenuOffer(offer);
}

export function desktopShellIdentity(): DesktopIdentity | null {
  return shell ? desktopIdentity(shell.platform, shell.trayEnabled()) : null;
}

export function localServerSupported(): boolean {
  return shell?.server.supported() ?? false;
}

export function startLocalServer(options: { realOpencodeData?: boolean } = {}): Promise<LocalServer> | null {
  return shell?.server.supported() ? shell.server.start(options) : null;
}
