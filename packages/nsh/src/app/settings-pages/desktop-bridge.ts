import { platform } from "nsh";
import { Application } from "nsh/desktop";

import { getDesktopKeepAwake, getDesktopLaunchAtLogin, getDesktopMinimizeToTray, isDesktopShell, restartDesktopApp as restartDesktopShell, setDesktopKeepAwake, setDesktopLaunchAtLogin, setDesktopMinimizeToTray } from "@/lib/desktop";
import { getRuntimeKey } from "@/lib/runtime-switch";

import type { DesktopAppBridge } from "../../ui/desktop-app-settings";
import { desktopWindowsAvailable as desktopAvailable } from "../../host/desktop-windows";

type ToggleStatus = { supported: boolean; enabled: boolean };

export type DesktopMiniChatShortcutStatus = { supported: boolean; combo: string | null; active: boolean; error?: "unsupported-combo" };
export type DesktopQuakeStatus = { supported: boolean; enabled: boolean; combo: string | null; storedCombo: string | null; active: boolean; heightFraction: number; error?: "unsupported-combo" };

type DesktopInvokeBridge = {
  invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
};

const desktopInvoke = async <T>(command: string, args: Record<string, unknown> = {}): Promise<T | null> => {
  if (!isLocalDesktop() || typeof window === "undefined") return null;
  const bridge = (window as unknown as { __OPENCHAMBER_DESKTOP__?: DesktopInvokeBridge }).__OPENCHAMBER_DESKTOP__;
  if (typeof bridge?.invoke !== "function") return null;
  try {
    return await bridge.invoke(command, args) as T;
  } catch {
    return null;
  }
};

const optionalCombo = (value: unknown): string | null | undefined => value === null || typeof value === "string" ? value : undefined;

const parseMiniChatStatus = (value: unknown): DesktopMiniChatShortcutStatus | null => {
  if (!value || typeof value !== "object") return null;
  const status = value as Record<string, unknown>;
  const combo = optionalCombo(status.combo);
  if (typeof status.supported !== "boolean" || typeof status.active !== "boolean" || combo === undefined) return null;
  if (status.error !== undefined && status.error !== "unsupported-combo") return null;
  return { supported: status.supported, combo, active: status.active, ...(status.error === "unsupported-combo" ? { error: "unsupported-combo" as const } : {}) };
};

const parseQuakeStatus = (value: unknown): DesktopQuakeStatus | null => {
  if (!value || typeof value !== "object") return null;
  const status = value as Record<string, unknown>;
  const combo = optionalCombo(status.combo);
  const storedCombo = optionalCombo(status.storedCombo);
  if (typeof status.supported !== "boolean" || typeof status.enabled !== "boolean" || typeof status.active !== "boolean"
    || typeof status.heightFraction !== "number" || !Number.isFinite(status.heightFraction) || combo === undefined || storedCombo === undefined) return null;
  if (status.error !== undefined && status.error !== "unsupported-combo") return null;
  return {
    supported: status.supported,
    enabled: status.enabled,
    combo,
    storedCombo,
    active: status.active,
    heightFraction: status.heightFraction,
    ...(status.error === "unsupported-combo" ? { error: "unsupported-combo" as const } : {}),
  };
};

export const getDesktopMiniChatGlobalShortcut = async (): Promise<DesktopMiniChatShortcutStatus | null> =>
  parseMiniChatStatus(await desktopInvoke("desktop_get_mini_chat_global_shortcut"));

export const setDesktopMiniChatGlobalShortcut = async (combo: string | null): Promise<DesktopMiniChatShortcutStatus | null> =>
  parseMiniChatStatus(await desktopInvoke("desktop_set_mini_chat_global_shortcut", { combo }));

export const getDesktopQuakeMode = async (): Promise<DesktopQuakeStatus | null> =>
  parseQuakeStatus(await desktopInvoke("desktop_get_quake_mode"));

export const setDesktopQuakeModeEnabled = async (enabled: boolean): Promise<DesktopQuakeStatus | null> =>
  parseQuakeStatus(await desktopInvoke("desktop_set_quake_mode_enabled", { enabled }));

export const setDesktopQuakeModeShortcut = async (combo: string | null): Promise<DesktopQuakeStatus | null> =>
  parseQuakeStatus(await desktopInvoke("desktop_set_quake_mode_shortcut", { combo }));

export const setDesktopQuakeModeHeight = async (heightFraction: number): Promise<DesktopQuakeStatus | null> =>
  parseQuakeStatus(await desktopInvoke("desktop_set_quake_mode_height", { heightFraction }));

export function desktopShortcutsBridge() {
  return {
    getDesktopMiniChatGlobalShortcut,
    setDesktopMiniChatGlobalShortcut,
    getDesktopQuakeMode,
    setDesktopQuakeModeShortcut,
  };
}

const electronPlatform = (): string | null =>
  platform.os === "macos" ? "darwin" : platform.os === "windows" ? "win32" : platform.os === "linux" ? "linux" : null;

const launchAtLogin = async (): Promise<ToggleStatus | null> => {
  if (!desktopAvailable) return null;
  if (isDesktopShell()) return getDesktopLaunchAtLogin();
  try {
    return { supported: true, enabled: await Application.launchAtLogin() };
  } catch {
    return { supported: false, enabled: false };
  }
};

const setLaunchAtLogin = async (enabled: boolean): Promise<ToggleStatus | null> => {
  if (!desktopAvailable) return null;
  if (isDesktopShell()) return setDesktopLaunchAtLogin(enabled);
  await Application.setLaunchAtLogin(enabled);
  return launchAtLogin();
};

export const restartDesktopApp = async (): Promise<boolean> => {
  if (!desktopAvailable) return false;
  if (isDesktopShell()) return restartDesktopShell();
  Application.restart();
  return true;
};

export const isLocalDesktop = () => desktopAvailable && getRuntimeKey() === "local";

export function desktopAppBridge(): DesktopAppBridge {
  return {
    isShell: desktopAvailable,
    isLocalOrigin: isLocalDesktop(),
    platform: electronPlatform(),
    getLaunchAtLogin: launchAtLogin,
    setLaunchAtLogin,
    getMinimizeToTray: getDesktopMinimizeToTray,
    setMinimizeToTray: setDesktopMinimizeToTray,
    getKeepAwake: getDesktopKeepAwake,
    setKeepAwake: setDesktopKeepAwake,
    getMiniChatGlobalShortcut: getDesktopMiniChatGlobalShortcut,
    setMiniChatGlobalShortcut: setDesktopMiniChatGlobalShortcut,
    restart: restartDesktopApp,
  };
}
