import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MobileNotificationsAsk } from "../../src/ui/mobile-notifications-ask";
import { mobileNotificationsAskState, mobileNotificationsAskStates } from "../../src/ui/mobile-notifications-ask.states";
import { probe } from "../probe";

export function MobileNotificationsAskFixture() {
  const state = mobileNotificationsAskState(String(host.params.state ?? host.params.unit ?? ""));
  const ask = signal(state.props.ask);
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then(() => ready.set(true));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const decline = probe("decline");
  const turnOn = probe("turn-on");
  const changeAsk = (next: { blocked: boolean } | null) => {
    probe(next ? "ask:blocked" : "ask:closed")();
    ask.set(next);
  };

  return (
    <View testID="fixture" class="h-full w-full bg-background antialiased" style={{ direction: state.direction }}>
      <View testID={`${state.id}-frame`} class="h-full w-full bg-background">
        {ready() ? (
          <MobileNotificationsAsk
            testID={state.id}
            ask={ask()}
            setNotificationsAsk={changeAsk}
            declinePhoneNotificationsAsk={decline}
            turnOnPhoneNotifications={() => {
              turnOn();
              const permission = state.permission;
              return permission === "pending" ? new Promise(() => {}) : Promise.resolve(permission);
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

export const mobileNotificationsAskFixtures = mobileNotificationsAskStates.map(
  ({ id }) => [id, MobileNotificationsAskFixture] as const,
);
