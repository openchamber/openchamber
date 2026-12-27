import { host, View } from "nsh";

import { isSettingsAnchorAvailable } from "@/lib/settings/search";

import type { DesktopAppBridge } from "../../src/ui/desktop-app-settings";
import { desktopAppStatuses } from "../../src/ui/desktop-app-settings.states";
import { OpenChamberPage } from "../../src/ui/open-chamber-page";
import { openChamberPageState, settingsAvailability } from "../../src/ui/open-chamber-page.states";
import { SettingsAvailabilityProvider } from "../../src/ui/settings-section";

const desktopBridge = (isLocalOrigin: boolean): DesktopAppBridge => ({
  isShell: true,
  isLocalOrigin,
  platform: host.params.desktop === "win32" ? "win32" : "darwin",
  getLaunchAtLogin: async () => desktopAppStatuses.launchAtLogin,
  setLaunchAtLogin: async (enabled) => ({ supported: true, enabled }),
  getMinimizeToTray: async () => desktopAppStatuses.minimizeToTray,
  setMinimizeToTray: async (enabled) => ({ supported: true, enabled }),
  getKeepAwake: async () => desktopAppStatuses.keepAwake,
  setKeepAwake: async (mode) => ({ supported: true, supportsPowerSource: true, mode }),
  getMiniChatGlobalShortcut: async () => desktopAppStatuses.miniChatShortcut,
  setMiniChatGlobalShortcut: async (combo) => ({ supported: true, combo, active: true }),
  restart: async () => true,
});

export function OpenChamberPageFixture() {
  const state = openChamberPageState(String(host.params.state ?? ""));
  const availability = settingsAvailability(state);
  const childSettings = availability.isDesktop
    ? { desktopApp: { desktop: desktopBridge(availability.isDesktopLocalOrigin) }, desktopNetwork: { isLocalDesktop: availability.isDesktopLocalOrigin, loadDesktopSettings: async () => ({}) } }
    : undefined;
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View class="h-[640px]" style={{ width: state.width }}>
        <SettingsAvailabilityProvider value={availability} isSettingsAnchorAvailable={(anchor) => isSettingsAnchorAvailable(anchor, availability)}>
          <OpenChamberPage testID={state.id} section={state.section} surface={state.surface} childSettings={childSettings} />
        </SettingsAvailabilityProvider>
      </View>
    </View>
  );
}
