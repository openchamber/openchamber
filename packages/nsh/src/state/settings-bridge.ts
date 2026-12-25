import { platform, signal } from "nsh";

import { syncDesktopSettings, type SettingsSyncedDetail } from "@/lib/persistence";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { followSettingsFile } from "@/lib/settingsFileSync";

export const outboundProxySupported = signal(false);
export const settingsLoaded = signal(false);

export function bridgeSettings(): void {
  addEventListener("openchamber:settings-synced", (event) => {
    if (!(event instanceof CustomEvent)) return;
    // SAFETY: packages/ui's dispatchSettingsSynced is the only sender of this event and sends a SettingsSyncedDetail.
    const { settings } = event.detail as SettingsSyncedDetail;
    if (settings.outboundProxySupported !== undefined) outboundProxySupported.set(settings.outboundProxySupported);
    settingsLoaded.set(true);
  });
  subscribeRuntimeEndpointChanged((detail) => {
    if (detail.runtimeKey === detail.previousRuntimeKey && detail.apiBaseUrl === detail.previousApiBaseUrl) return;
    outboundProxySupported.set(false);
    settingsLoaded.set(false);
    queueMicrotask(() => void syncDesktopSettings());
  });
  followSettingsFile();
  if (platform.os !== "web") void syncDesktopSettings();
}
