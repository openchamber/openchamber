import { Text, View } from "nsh";

import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { SettingsAnchorView, SettingsSection } from "./settings-section";

export type AppLinkSecuritySettingsProps = {
  testID?: string;
};

export function AppLinkSecuritySettings(props: AppLinkSecuritySettingsProps = {}) {
  const trustedSchemes = select(useAppLinkTrustStore, (state) => state.trustedSchemes);
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.openchamber.appLinks.title")}
      description={t("settings.openchamber.appLinks.info")}
    >
      <SettingsAnchorView settingsItem="general.app-links" class="gap-1" testID={props.testID}>
        {trustedSchemes().length === 0 ? (
          <Text testID={partID("empty")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t("settings.openchamber.appLinks.empty")}
          </Text>
        ) : trustedSchemes().map((scheme) => {
          const label = `${scheme}://`;
          return (
            <View testID={partID(`row-${scheme}`)} class="flex-row items-center justify-between gap-2 py-0.5">
              <Text class="min-w-0 shrink truncate font-mono text-[13px] leading-[19.5px]">{label}</Text>
              <Button
                testID={partID(`remove-${scheme}`)}
                variant="ghost"
                size="xs"
                onPress={() => snapshot(useAppLinkTrustStore).removeTrustedScheme(scheme)}
                class={`font-normal text-muted-foreground hover:text-foreground transition-colors duration-150 ease-out max-[1025px]:pointer-coarse:gap-1.5 max-[1025px]:pointer-coarse:px-2.5 max-[1025px]:pointer-coarse:rounded-[7px] ${FOCUS_FILL}`}
                accessibilityLabel={t("settings.openchamber.appLinks.removeAria", { scheme: label })}
                label={t("settings.common.actions.delete")}
              />
            </View>
          );
        })}
      </SettingsAnchorView>
    </SettingsSection>
  );
}
