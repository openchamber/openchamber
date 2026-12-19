import { useUIStore } from "@/stores/useUIStore";

import { SettingsApp } from "../app/settings";
import { SETTINGS_PAGE_REGISTRY } from "../app/settings-pages/pages";
import { showSettingsInAddress } from "../app/web-settings-route";
import { select } from "../state/bind";

export function SettingsSurface() {
  showSettingsInAddress(
    select(useUIStore, (state) => state.isSettingsDialogOpen),
    select(useUIStore, (state) => state.settingsPage),
  );
  return <SettingsApp pages={SETTINGS_PAGE_REGISTRY} />;
}
