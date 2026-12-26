import { Image, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { OpenChamberBadge } from "./account-badges";
import { icons } from "./icons";

export type ReceivedPageSenderProps = {
  sender: {
    label: string;
    contact: "confirmed" | "unconfirmed" | "keys-changed";
  };
  testID?: string;
};

export function ReceivedPageSender(props: ReceivedPageSenderProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <View testID={props.testID} class="shrink-0 flex-col gap-1.5 px-3 pt-1.5 text-[13px] leading-[19.5px]">
      <View testID={id("identity")} class="min-w-0 flex-row items-center gap-1.5">
        <Text testID={id("label")} class="min-w-0 shrink truncate text-foreground" style={{ writingDirection: "auto" }}>
          {t("chat.sharedPage.account.from", { label: props.sender.label })}
        </Text>
        <OpenChamberBadge parentText="13px" testID={id("badge")} />
      </View>
      {props.sender.contact === "keys-changed" ? (
        <View testID={id("warning")} class="min-w-0 flex-row items-center gap-1 text-status-warning">
          <Image testID={id("icon")} src={icons.alert} accessibilityElementsHidden class="size-3.5 shrink-0 tint-current" />
          <Text testID={id("message")} class="min-w-0 shrink text-start">{t("chat.sharedPage.account.keysChanged")}</Text>
        </View>
      ) : null}
    </View>
  );
}
