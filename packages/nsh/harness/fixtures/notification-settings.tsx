import { host, platform, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { NotificationSettings } from "../../src/ui/notification-settings";
import { NOTIFICATION_SETTINGS_UI_STATE, notificationSettingsStates } from "../../src/ui/notification-settings.states";
import { probe } from "../probe";

export function NotificationSettingsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  useUIStore.setState(NOTIFICATION_SETTINGS_UI_STATE);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {notificationSettingsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-col">
            <NotificationSettings
              testID={id}
              runtime="browser"
              notificationPermission="granted"
              requestNotificationPermission={async () => "granted"}
              browserPush={{
                supported: true,
                isSubscribed: async () => false,
                enable: async () => {
                  probe(`${id}:pushEnable`)();
                  return { status: "enabled" };
                },
                disable: async () => {
                  probe(`${id}:pushDisable`)();
                  return { status: "disabled" };
                },
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
