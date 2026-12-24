import { View } from "nsh";

import { useExtensionNotificationSettings } from "@/components/sections/openchamber/useExtensionNotificationSettings";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { SETTINGS_OPTION_STACK_CLASS, SettingsCheckboxRow, SettingsSection } from "./settings-section";

export function ExtensionNotificationSettings(props: { testID?: string }) {
  const settings = useHook(() => useExtensionNotificationSettings(false));
  const shown = memo(() => settings().notifyGuests.length > 0);

  return (
    <If when={shown()}>
      <SettingsSection
        testID={props.testID}
        settingsItem="notifications.extensions"
        title={t("settings.notifications.extensions.title")}
        info={t("settings.notifications.extensions.info")}
      >
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <Each of={settings().notifyGuests} key={(guest) => guest.id}>
            {(guest) => (
              <SettingsCheckboxRow
                testID={props.testID ? `${props.testID}-${guest().id}` : undefined}
                checked={guest().notifyEnabled === true}
                disabled={settings().busyGuestId === guest().id}
                onChange={(checked: boolean) => void settings().toggleGuestNotify(guest().id, checked)}
                label={guest().name}
                ariaLabel={t("settings.notifications.extensions.toggleAria", { name: guest().name })}
              />
            )}
          </Each>
        </View>
      </SettingsSection>
    </If>
  );
}
