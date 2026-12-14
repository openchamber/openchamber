import { SettingsApp } from "../app/settings";
import { SETTINGS_PAGE_REGISTRY } from "../app/settings-pages/pages";

export function SettingsSurface() {
  return <SettingsApp pages={SETTINGS_PAGE_REGISTRY} />;
}
