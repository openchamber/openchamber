import { View } from "nsh";

import { NotificationChannelCard } from "../../src/ui/notification-channel-card";
import { notificationChannelCardStates } from "../../src/ui/notification-channel-card.states";
import { probe } from "../probe";

export function NotificationChannelCardFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {notificationChannelCardStates.map(({ id, width, direction, channel }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <NotificationChannelCard
            testID={id}
            channel={channel}
            guest={null}
            onChanged={async () => probe(`${id}:changed`)()}
            connectNotificationChannel={async (providerId, input) => {
              probe(`${id}:connect:${providerId}:${input.token}:${input.username ?? ""}:${input.instance ?? ""}`)();
              return input.token === "refused"
                ? { ok: false, code: "TOKEN_REFUSED", message: null }
                : { ok: true, account: { instance: input.instance ?? "https://slack.com", account: { id: "U1", login: "dev", connectedAt: 0, status: "valid" } } };
            }}
            disconnectNotificationChannel={async (providerId) => {
              probe(`${id}:disconnect:${providerId}`)();
              return true;
            }}
            openExternalUrl={async (url) => {
              probe(`${id}:open:${url}`)();
              return true;
            }}
          />
        </View>
      ))}
    </View>
  );
}
