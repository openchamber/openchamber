import { platform } from "nsh";
import { currentWindow, type MenuItem } from "nsh/desktop";

import { createDesktopBridge, desktopIdentity, type DesktopBridge, type DesktopIdentity } from "./bridge";
import { flushDesktopState } from "./persistence";
import type { LocalServer } from "./server";
import { forgetRelayWindow } from "./tunnels";
import { stopThisWindow } from "./window-request";
import { DesktopShell, type DesktopPlatform, type DesktopShellOptions } from "./shell";
import type { WindowLink } from "./window-link";

export type { DesktopArgs, DesktopBridge, DesktopIdentity } from "./bridge";
export type { DesktopEvent, DesktopValue } from "./shell";
export type { LocalServer } from "./server";

let shell: DesktopShell | null = null;
let bridge: DesktopBridge | null = null;
let link: WindowLink | null = null;

function desktopPlatform(): DesktopPlatform | null {
  const os = platform.os;
  return os === "macos" || os === "windows" || os === "linux" ? os : null;
}

export async function joinFirstWindow(): Promise<void> {
  const { WindowLink: Link } = await import("./window-link");
  link = await Link.join();
}

export function startDesktopShell(options: Omit<DesktopShellOptions, "platform" | "link"> = {}): DesktopShell | null {
  if (shell) return shell;
  const os = desktopPlatform();
  if (!os) return null;
  const started = new DesktopShell({ ...options, platform: os, link: link ?? undefined });
  shell = started;
  if (link) return started;
  started.quitSignal.addEventListener("abort", () => started.emitAll("openchamber:quitting", true));
  started.start();
  return started;
}

export async function otherWindows() {
  const { OtherWindows } = await import("./other-windows");
  const first = shell;
  if (!first) throw new Error("The desktop shell has not started");
  return first.otherWindows(() => new OtherWindows(first));
}

export function useDesktopBridge(): DesktopBridge | null {
  if (!shell) return null;
  const window = currentWindow();
  const created = createDesktopBridge(shell, window);
  bridge ??= created;
  link?.serve(shell, window.id);
  window.on("close", () => {
    forgetRelayWindow(window.id);
    if (bridge === created) bridge = null;
    if (link) void flushDesktopState().finally(stopThisWindow);
  });
  return created;
}

export function desktopBridge(): DesktopBridge | null {
  return bridge;
}

export function configureDesktopMenu(offer: { offered: ReadonlySet<string>; appItems: readonly MenuItem[] }): void {
  shell?.setMenuOffer(offer);
}

export function tellOtherWindows(event: string, detail: Parameters<WindowLink["tellOthers"]>[1]): void {
  link?.tellOthers(event, detail);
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
