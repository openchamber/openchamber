import { Text, View } from "nsh";
import type { InstalledGuest } from "@/lib/guests/types";

import { t } from "../lib/i18n";
import { SETTINGS_HELPER_CLASS } from "./settings-section";

export type ExtensionProviderPermissionsProps = {
  guest: InstalledGuest;
  testID?: string;
};

export function ExtensionProviderPermissions(props: ExtensionProviderPermissionsProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => {
    const { guest } = props;
    const { quota, capabilities: { requested, granted } } = guest;
    return (
      <>
        {quota ? (
          <Text testID={id("quota")} class="text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
            {quota.providers.length > 0
              ? t("settings.extensions.service.providesQuota", { list: quota.providers.join(", ") })
              : t("settings.extensions.service.providesQuota.none")}
          </Text>
        ) : null}
        {requested.includes("opencode") ? (
          <Text testID={id("opencode")} class="text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
            {t("settings.extensions.capability.opencode.detail")}
          </Text>
        ) : null}
        {requested.includes("providerAccounts") && granted.includes("providerAccounts") ? (
          <View>
            <Text testID={id("accounts")} class="text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
              {t("settings.extensions.capability.providerAccounts")}
            </Text>
            <Text testID={id("accounts-detail")} class={`text-start ${SETTINGS_HELPER_CLASS}`}>
              {t("settings.extensions.capability.providerAccounts.detail")}
            </Text>
          </View>
        ) : null}
      </>
    );
  };
}
