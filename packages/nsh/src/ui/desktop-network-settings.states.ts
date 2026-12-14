import type { DesktopSettings } from "@/lib/desktop";

export type DesktopNetworkSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const DESKTOP_API_BASE_URL = "http://127.0.0.1:4096";
export const DESKTOP_LAN_ADDRESS = "192.168.1.20";
export const DESKTOP_SETTINGS: DesktopSettings = {
  desktopLanAccessEnabled: true,
  hasDesktopUiPassword: true,
  desktopLanAccessActive: true,
};

export function networkSettingsForCase(name: string | null): DesktopSettings | null {
  switch (name) {
    case "desktop-network-settings-enterprise": return { ...DESKTOP_SETTINGS, desktopLanAccessActive: false, desktopLanAccessBlockedReason: "enterprise-mode" };
    case "desktop-network-settings-missing-password": return { ...DESKTOP_SETTINGS, hasDesktopUiPassword: false, desktopLanAccessActive: false, desktopLanAccessBlockedReason: "missing-password" };
    case "desktop-network-settings-load-failed": return null;
    default: return DESKTOP_SETTINGS;
  }
}

export const desktopNetworkSettingsStates: readonly DesktopNetworkSettingsState[] = [
  { id: "desktop-network-settings-base", width: 480, direction: "ltr" },
  { id: "desktop-network-settings-narrow", width: 260, direction: "ltr" },
  { id: "desktop-network-settings-rtl", width: 480, direction: "rtl" },
];
