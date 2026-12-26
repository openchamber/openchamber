import { Image, Text, View } from "nsh";

import type { AccountKeys } from "@/lib/account/storage";

import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { SettingsGroupTitle } from "./settings-section";
import { locale, t } from "../lib/i18n";
import { dateToLocaleTimeString } from "../lib/i18n/intl";

export type InvitePanelProps = {
  invitation: AccountKeys["invitation"];
  busy: boolean;
  onOpen: () => void;
  onClose: () => void;
  qrDataUrl?: string | null;
  testID?: string;
};

export function InvitePanel(props: InvitePanelProps) {
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const invitation = props.invitation;
    if (!invitation) {
      return (
        <Button testID={props.testID} size="sm" variant="outline" class="self-start" disabled={props.busy} onPress={props.onOpen} label={t("settings.account.storage.invite.title")} />
      );
    }
    const time = dateToLocaleTimeString(new Date(invitation.expiresAt), locale(), { hour: "2-digit", minute: "2-digit" });
    return (
      <View testID={props.testID} class="min-w-0 max-w-full gap-2 rounded-md bg-tile-inset p-3">
        <SettingsGroupTitle>{t("settings.account.storage.invite.title")}</SettingsGroupTitle>
        <Text testID={partID("description")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {t("settings.account.storage.invite.description")}
        </Text>
        {props.qrDataUrl ? (
          <Image
            testID={partID("qr")}
            src={props.qrDataUrl}
            role="image"
            accessibilityLabel={t("settings.account.storage.invite.qrAlt")}
            class="size-44 rounded-md bg-white p-1"
          />
        ) : null}
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <Text testID={partID("waiting")} class="min-w-0 max-w-full shrink text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t("settings.account.storage.invite.waiting")}
            <BusyDots /> {t("settings.account.storage.code.expires", { time })}
          </Text>
          <Button testID={partID("cancel")} size="sm" variant="ghost" disabled={props.busy} onPress={props.onClose} label={t("settings.common.actions.cancel")} />
        </View>
      </View>
    );
  };
}
