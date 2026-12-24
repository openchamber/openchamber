import { cleanup, View } from "nsh";

import { DesktopAppSettings, DesktopQuickAccessSettings } from "../../src/ui/desktop-app-settings";
import type { DesktopAppBridge } from "../../src/ui/desktop-app-settings";
import { DESKTOP_APP_SETTINGS_WIDTH, desktopAppDirections, desktopAppSavedSettings, desktopAppStatuses } from "../../src/ui/desktop-app-settings.states";
import { probe } from "../probe";

export function DesktopAppSettingsFixture() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target.includes("/api/config/settings")) return Response.json(desktopAppSavedSettings);
    return originalFetch(input, init);
  };
  cleanup(() => { globalThis.fetch = originalFetch; });
  const restarted = probe("desktop-restart");
  const keepAwakeSet = probe("desktop-keep-awake-set");
  const bridge: DesktopAppBridge = {
    isShell: true,
    isLocalOrigin: true,
    platform: "darwin",
    getLaunchAtLogin: async () => desktopAppStatuses.launchAtLogin,
    setLaunchAtLogin: async (enabled) => ({ supported: true, enabled }),
    getMinimizeToTray: async () => desktopAppStatuses.minimizeToTray,
    setMinimizeToTray: async (enabled) => ({ supported: true, enabled }),
    getKeepAwake: async () => desktopAppStatuses.keepAwake,
    setKeepAwake: async (mode) => {
      keepAwakeSet();
      return { supported: true, supportsPowerSource: true, mode };
    },
    getMiniChatGlobalShortcut: async () => desktopAppStatuses.miniChatShortcut,
    setMiniChatGlobalShortcut: async (combo) => ({ supported: true, combo, active: true }),
    restart: async () => {
      restarted();
      return true;
    },
  };
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground antialiased">
      {desktopAppDirections.map((direction) => (
        <View testID={`desktop-${direction}-frame`} class="flex-col gap-4" style={{ width: DESKTOP_APP_SETTINGS_WIDTH, direction }}>
          <DesktopAppSettings testID={`desktop-${direction}`} desktop={bridge} restartDrafts={{ setDraft: () => undefined, networkBlocked: () => false, save: async () => true }} />
          <DesktopQuickAccessSettings testID={`quick-${direction}`} desktop={bridge} />
        </View>
      ))}
    </View>
  );
}
