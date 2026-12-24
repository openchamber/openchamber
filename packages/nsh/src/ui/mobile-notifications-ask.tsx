import { signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";

type NotificationsAsk = { blocked: boolean } | null;
type PhoneNotificationsState = "on" | "off" | "blocked" | "error";

export type MobileNotificationsAskProps = {
  ask?: NotificationsAsk;
  setNotificationsAsk?: (ask: NotificationsAsk) => void;
  declinePhoneNotificationsAsk?: () => void;
  turnOnPhoneNotifications?: () => Promise<PhoneNotificationsState>;
  testID?: string;
};

export function MobileNotificationsAsk(props: MobileNotificationsAskProps) {
  const busy = signal(false);
  const blocked = () => props.ask?.blocked === true;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const notNow = () => {
    props.declinePhoneNotificationsAsk?.();
    props.setNotificationsAsk?.(null);
  };

  const turnOn = async () => {
    if (busy() || blocked() || !props.ask) return;
    busy.set(true);
    let state: PhoneNotificationsState = "error";
    try {
      state = await props.turnOnPhoneNotifications?.() ?? "error";
    } catch {
      state = "error";
    }
    busy.set(false);
    if (state === "on" || state === "error") {
      props.setNotificationsAsk?.(null);
      return;
    }
    props.declinePhoneNotificationsAsk?.();
    props.setNotificationsAsk?.({ blocked: true });
  };

  return (
    <MobileOverlayPanel
      testID={props.testID}
      open={props.ask != null}
      title={t("mobile.account.notificationsAsk.title")}
      closeLabel={t("dialog.common.actions.close")}
      onClose={notNow}
      footer={(
        <View class="flex-row items-center justify-end gap-2">
          <Button
            testID={id("not-now")}
            variant="ghost"
            onPress={notNow}
            label={t("mobile.account.notificationsAsk.notNow")}
          />
          {blocked() ? null : (
            <Button
              testID={id("turn-on")}
              onPress={() => void turnOn()}
              disabled={busy()}
              label={t("mobile.account.notificationsAsk.turnOn")}
            />
          )}
        </View>
      )}
    >
      <View class="gap-2 px-2 pb-1">
        <Text testID={id("description")} class="text-start text-[16px] leading-[24px] text-surface-elevated-foreground">
          {t("mobile.account.notificationsAsk.description")}
        </Text>
        {blocked() ? (
          <Text testID={id("warning")} class="text-start text-[12.5px] leading-[18px] text-status-warning">
            {t("mobile.account.notificationsAsk.blocked")}
          </Text>
        ) : null}
      </View>
    </MobileOverlayPanel>
  );
}
