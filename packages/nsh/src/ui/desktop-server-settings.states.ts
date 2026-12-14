import type { DesktopServerServiceStatus } from "@/lib/desktopServerService";

export const DESKTOP_SERVER_STARTED_AT = Date.UTC(2026, 11, 10, 9, 41);

const running: DesktopServerServiceStatus = { supported: true, keepRunning: false, blockedReason: null, running: true, startedAt: DESKTOP_SERVER_STARTED_AT };

export type DesktopServerSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  loaded: boolean;
  status: DesktopServerServiceStatus | null;
};

export const desktopServerSettingsStates: readonly DesktopServerSettingsState[] = [
  { id: "desktop-server-settings-loading", width: 520, direction: "ltr", loaded: false, status: null },
  { id: "desktop-server-settings-unavailable", width: 520, direction: "ltr", loaded: true, status: null },
  { id: "desktop-server-settings-running", width: 520, direction: "ltr", loaded: true, status: running },
  { id: "desktop-server-settings-keep-running", width: 520, direction: "ltr", loaded: true, status: { ...running, keepRunning: true } },
  { id: "desktop-server-settings-not-responding", width: 520, direction: "ltr", loaded: true, status: { ...running, running: false, startedAt: null } },
  { id: "desktop-server-settings-appimage", width: 520, direction: "ltr", loaded: true, status: { ...running, blockedReason: "appimage" } },
  { id: "desktop-server-settings-policy", width: 520, direction: "ltr", loaded: true, status: { ...running, blockedReason: "policy" } },
  { id: "desktop-server-settings-unsupported", width: 520, direction: "ltr", loaded: true, status: { ...running, supported: false, blockedReason: "unsupported" } },
  { id: "desktop-server-settings-narrow", width: 220, direction: "ltr", loaded: true, status: { ...running, blockedReason: "appimage" } },
  { id: "desktop-server-settings-rtl", width: 520, direction: "rtl", loaded: true, status: running },
];
