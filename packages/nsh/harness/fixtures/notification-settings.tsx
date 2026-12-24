import { host, platform, View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";
import type { InstalledGuest } from "@/lib/guests/types";
import { useUIStore } from "@/stores/useUIStore";

import { NotificationSettings } from "../../src/ui/notification-settings";
import { NOTIFICATION_SETTINGS_UI_STATE, notificationSettingsStates } from "../../src/ui/notification-settings.states";
import { probe } from "../probe";

const extension = (id: string, notify: boolean, notifyEnabled: boolean): InstalledGuest => {
  const capabilities = notify ? ["notify" as const] : [];
  return { id, name: id, icon: "window", capabilities: { requested: capabilities, granted: capabilities }, notifyEnabled };
};

export function NotificationSettingsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  useUIStore.setState(NOTIFICATION_SETTINGS_UI_STATE);
  if (host.params.extensions === "true") {
    useGuestsStore.setState({ guests: [extension("loud", true, true), extension("muted", true, false), extension("silent", false, true)] });
  }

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
