import { useUIStore } from "@/stores/useUIStore";
import type { MobileKeepScreenAwake } from "@/stores/useUIStore";

import { t, type I18nKey } from "../lib/i18n";
import { SettingsChipGroup, SettingsFieldRow, SettingsSection } from "./settings-section";

export type MobileAppSettingsProps = {
  canKeepScreenAwake?: boolean;
  testID?: string;
};

const KEEP_SCREEN_AWAKE_OPTIONS = [
  { value: "off", labelKey: "settings.mobileApp.keepScreenAwake.option.off" },
  { value: "working", labelKey: "settings.mobileApp.keepScreenAwake.option.working" },
  { value: "always", labelKey: "settings.mobileApp.keepScreenAwake.option.always" },
] as const satisfies readonly { value: MobileKeepScreenAwake; labelKey: I18nKey }[];

export function MobileAppSettings(props: MobileAppSettingsProps = {}) {
  const label = () => t("settings.mobileApp.keepScreenAwake.label");
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => props.canKeepScreenAwake ? (
    <SettingsSection testID={props.testID} title={t("settings.layout.general.mobileApp.title")}>
      <SettingsFieldRow
        testID={partID("row")}
        label={label()}
        info={t("settings.mobileApp.keepScreenAwake.info")}
        infoTestID={partID("info")}
        infoPopupTestID={partID("hint")}
        settingsItem="general.keep-screen-awake"
      >
        <SettingsChipGroup
          testID={partID("choices")}
          value={useUIStore((state) => state.mobileKeepScreenAwake)}
          options={KEEP_SCREEN_AWAKE_OPTIONS.map(({ value, labelKey }) => ({
            value,
            label: t(labelKey),
            testID: partID(value),
          }))}
          onChange={(value: MobileKeepScreenAwake) => useUIStore.getState().setMobileKeepScreenAwake(value)}
          accessibilityLabel={label()}
        />
      </SettingsFieldRow>
    </SettingsSection>
  ) : null;
}
